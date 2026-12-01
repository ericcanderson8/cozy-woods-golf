// Feature 07a island (?island=party): a grey lobby screen on top of core/net.js.
// Party list + create/join when you are not in a party; members, ready, kick, start when you are.
// The 3D part is greybox only: a grey floor with 8 grey pads; each player stands on a pad as a capsule in their colour.
import { getNet } from '../../core/net.js';
import { mountLobbyUI } from './lobby-ui.js';

export default function mount(app) {
  const { THREE, scene, camera } = app;
  const params = app.params || new URLSearchParams(location.search);
  const net = getNet();
  // ?lag=150&jitter=40 sets the client's fake lag from the URL (handy for tests and a second tab)
  if (params.has('lag') || params.has('jitter')) net.setFakeLag(+params.get('lag') || 0, +params.get('jitter') || 0);

  // ---- greybox stage
  // the lobby panel covers the left ~400px, so the camera sits left of centre and the row of pads lands on the right
  camera.position.set(-3.2, 4.6, 12);
  camera.lookAt(-3.2, 0.9, 0);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(18, 0.2, 8), new THREE.MeshStandardMaterial({ color: 0x9aa3ab }));
  floor.position.y = -0.1; floor.receiveShadow = true; scene.add(floor);
  const PAD_X = (i) => (i - 3.5) * 1.5;
  const pads = [];
  for (let i = 0; i < 8; i++) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0xb9c0c6 }));
    pad.position.set(PAD_X(i), 0.06, 0); pad.receiveShadow = true; scene.add(pad); pads.push(pad);
  }
  const figures = new Map(); // member id -> { group, body, mat, hat, ring }
  function figureFor(id) {
    let f = figures.get(id);
    if (f) return f;
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.7, 6, 16), mat);
    body.position.y = 0.12 + 0.63; body.castShadow = true; group.add(body);
    const hat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.34), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    hat.position.y = 1.55; hat.castShadow = true; group.add(hat); // white block = host
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 32), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.16; group.add(ring); // white ring = ready
    scene.add(group);
    f = { group, body, mat, hat, ring, bob: Math.random() * 6 };
    figures.set(id, f);
    return f;
  }
  function syncFigures() {
    const members = (net.state.party && net.state.party.members) || [];
    const keep = new Set(members.map((m) => m.id));
    for (const [id, f] of figures) if (!keep.has(id)) { scene.remove(f.group); figures.delete(id); }
    members.forEach((m, i) => {
      const f = figureFor(m.id);
      f.mat.color.set(m.color || '#888888');
      f.group.position.set(PAD_X(i), 0, 0);
      f.hat.visible = !!m.host; f.ring.visible = !!m.ready;
      f.ready = !!m.ready;
    });
  }
  app.onFrame((dt, now) => {
    for (const f of figures.values()) f.body.position.y = 0.75 + (f.ready ? Math.abs(Math.sin(now / 260 + f.bob)) * 0.12 : 0);
  });

  const ui = mountLobbyUI(app.hud, net, {
    onChange: syncFigures,
    onGameStart(m) {
      // every client goes to the hole island (still solo for now); feature 07 will read sessionStorage 'golf.gameStart'
      setTimeout(() => { location.href = location.pathname + '?island=' + encodeURIComponent(m.island || 'hole') + '&t=' + encodeURIComponent(net.token); }, params.has('stay') ? 1e9 : 700);
    },
  });
  syncFigures();
  import('../../core/ui/menu.js').then((m) => m.mountMenu(app, { page: 'lobby', net })); // B1: Esc settings menu + bug reports
  app.expose('party', { net, state: net.state, ui, figures });
}
