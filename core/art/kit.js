// Loads (once) the look-dev kit pieces and golfer models exported from Blender (art/look-dev, art/golfers).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();
export const KIT_URL = '/core/art/assets/kit/';
export const GOLFER_URL = '/core/art/assets/golfers/';

export function loadGLB(url) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return cache.get(url);
}
export const loadKit = (name) => loadGLB(`${KIT_URL}${name}.glb`);

// first mesh of a kit piece (each kit piece is one mesh)
export async function kitMesh(name) {
  const g = await loadKit(name);
  let mesh = null;
  g.scene.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
  return mesh;
}

// every primitive of a kit piece as { geometry, material } with its node transform baked in (for instancing)
const partsCache = new Map();
export function kitParts(name) {
  if (!partsCache.has(name)) partsCache.set(name, loadKit(name).then((g) => {
    g.scene.updateMatrixWorld(true);
    const out = [];
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // Lambert, flat shaded: the kit is matte low-poly, and it is drawn many times. Exception: materials named
      // *smooth* (tree v2) keep the exported normals: their leaves carry the crown's custom normals so the canopy
      // lights as one soft shape; they are two-sided, and the back of a leaf keeps the same (outward) normal
      const smooth = /smooth/.test(o.material.name);
      const material = new THREE.MeshLambertMaterial({ color: o.material.color, vertexColors: !!geometry.attributes.color, flatShading: !smooth, name: o.material.name });
      if (smooth && o.material.side === THREE.DoubleSide) {
        material.side = THREE.DoubleSide;
        material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif'); };
        material.customProgramCacheKey = () => 'kit-smooth-2s';
      }
      out.push({ geometry, material });
    });
    return out;
  }));
  return partsCache.get(name);
}

// one InstancedMesh per primitive of a kit piece, for a list of matrices
export async function instanced(name, matrices, { shadows = true } = {}) {
  const parts = await kitParts(name);
  const g = new THREE.Group();
  g.name = `kit-${name}`;
  for (const { geometry, material } of parts) {
    const im = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = shadows; im.receiveShadow = true;
    g.add(im);
  }
  return g;
}
