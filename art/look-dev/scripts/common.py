# Cozy Woods look-dev: shared palette, materials, lighting/sky and the asset-kit builders.
# Imported by build_kit.py and build_hole.py (same folder). Blender 4.4, bpy + bmesh + numpy.
import bpy, bmesh, math, random
from mathutils import Vector, Matrix

# ───────── Palette (sRGB hex; the style guide lists the same values) ─────────
PAL = {
    # playing surfaces
    'green':      '#7CC850', 'green_lt': '#88D25A', 'green_dk': '#70BB47',
    'fringe':     '#62B040',
    'fairway':    '#5AA43A', 'fairway_lt': '#68B244', 'fairway_dk': '#4E9533',
    'rough':      '#3F7D2C', 'rough_dk': '#346A25', 'rough_lt': '#4C8C33',
    'tuft_base':  '#2E6223', 'tuft_mid': '#4E8A30', 'tuft_tip': '#8DB548',
    'sand':       '#EAD39A', 'sand_dk': '#D6B97E', 'lip':      '#7A5838',
    'water':      '#3C93A6', 'water_deep': '#2A6E86', 'bed': '#4F6B45',
    'rock':       '#8E877C', 'rock_dk': '#6F695F', 'moss': '#6F8F37',
    'forest':     '#3A7029', 'soil': '#5C4030',
    # trees and plants
    'bark':       '#6E4B2E', 'bark_dk': '#4F3521', 'birch': '#E9E2D0',
    'leaf_dk':    '#3E8A34', 'leaf':     '#5DA83A', 'leaf_lt': '#A5B83E',
    'leaf_gold':  '#E4A23C', 'leaf_rust': '#CC6A2E', 'pine':   '#2F6E3A', 'pine_lt': '#3F8540',
    'flower_pk':  '#F28DB0', 'flower_yl': '#F7D64A', 'flower_wh': '#FFF6E8',
    'reed':       '#6E9A3C', 'reed_tip': '#B8B65A', 'cattail': '#7A4E2C',
    'lily':       '#4E9A3A', 'lily_lt': '#6DB24A',
    # props
    'cup_liner':  '#F3F0E8', 'cup_dark': '#2B2420', 'flag': '#E4503A', 'stick': '#F4EFE4', 'stick_band': '#E4503A',
    'wood':       '#9A6A3C', 'wood_dk': '#7A5230',
    'ball':       '#FFFFFF',
    # sky
    'sky_horizon': '#FFDDA6', 'sky_low': '#F7C9A0', 'sky_mid': '#9CC6EC', 'sky_top': '#5E93D8',
    'cloud':      '#FFF1E2', 'cloud_shade': '#F2C6B4', 'sun': '#FFD8A8',
}

def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def lin(hexstr):
    h = hexstr.lstrip('#')
    return tuple(srgb_to_lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))

def srgb(hexstr):
    h = hexstr.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

_MATS = {}
def mat(key, rough=0.9, metal=0.0, double=False, spec=0.25):
    """One flat-colour material per palette key (cached)."""
    name = f'cw_{key}'
    if name in _MATS: return _MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*lin(PAL[key]), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    try: b.inputs['Specular IOR Level'].default_value = spec
    except Exception: pass
    m.use_backface_culling = not double
    m.diffuse_color = (*lin(PAL[key]), 1)
    _MATS[name] = m
    return m

def vcol_mat(name='cw_vcol', rough=0.95, double=True):
    """Material that reads the 'Col' vertex colour (grass tufts, reeds): exported to glTF as COLOR_0."""
    if name in _MATS: return _MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    try: b.inputs['Specular IOR Level'].default_value = 0.15
    except Exception: pass
    m.use_backface_culling = not double
    _MATS[name] = m
    return m

# ───────── bmesh helpers ─────────
class Builder:
    """Collects parts into one bmesh, each part with its own material slot."""
    def __init__(self, name, seed=1):
        self.name = name; self.bm = bmesh.new(); self.mats = []; self.rng = random.Random(seed)
        self.col = None
    def slot(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def _finish_part(self, verts, m, mtx, jitter=0.0, vcol=None):
        bm = self.bm
        for v in verts:
            if jitter: v.co += Vector((self.rng.uniform(-jitter, jitter) for _ in range(3)))
            v.co = mtx @ v.co
        faces = {f for v in verts for f in v.link_faces}
        idx = self.slot(m)
        for f in faces: f.material_index = idx
        if vcol is not None:
            if self.col is None: self.col = bm.loops.layers.color.new('Col')
            for f in faces:
                for l in f.loops: l[self.col] = vcol(l.vert.co)
        return faces
    def ico(self, m, r, loc, scale=(1, 1, 1), jitter=0.0, rot=0.0, subdiv=1):
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=r)
        mtx = Matrix.Translation(loc) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Diagonal((*scale, 1))
        # jitter in unit space before scaling: apply scale after jitter
        for v in res['verts']:
            v.co += Vector((self.rng.uniform(-jitter, jitter) for _ in range(3))) * r
        return self._finish_part(res['verts'], m, mtx)
    def cone(self, m, r1, r2, depth, loc, segs=7, jitter=0.0, rot=0.0, tilt=(0, 0)):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        for v in res['verts']: v.co.z += depth / 2   # base at z=0
        mtx = Matrix.Translation(loc) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y')
        return self._finish_part(res['verts'], m, mtx, jitter)
    def poly(self, m, pts, faces, vcol=None):
        vs = [self.bm.verts.new(p) for p in pts]
        fs = []
        for f in faces:
            try: fs.append(self.bm.faces.new([vs[i] for i in f]))
            except ValueError: pass
        idx = self.slot(m)
        for f in fs: f.material_index = idx
        if vcol is not None:
            if self.col is None: self.col = self.bm.loops.layers.color.new('Col')
            for f in fs:
                for l in f.loops: l[self.col] = vcol(l.vert.co)
        return fs
    def build(self, smooth=False):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me); bm.free()
        for m in self.mats: me.materials.append(m)
        for p in me.polygons: p.use_smooth = smooth
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)

# ───────── Kit assets (origin at base, metres) ─────────
def tree_round(seed=3, name='tree_round'):
    """Broadleaf: tapered 6-sided trunk + three chunky faceted canopy blobs. ~5.5 m."""
    b = Builder(name, seed); r = b.rng
    b.cone(mat('bark'), 0.30, 0.16, 2.6, (0, 0, 0), segs=6, jitter=0.03)
    b.cone(mat('bark'), 0.10, 0.05, 1.0, (0.15, 0, 1.6), segs=4, tilt=(0, 0.7))        # a side branch
    leaves = [mat('leaf'), mat('leaf_dk'), mat('leaf_lt')]
    for (x, y, z, rr, li) in [(0, 0, 3.2, 1.5, 0), (0.8, 0.35, 4.1, 1.1, 2), (-0.7, -0.3, 4.2, 1.05, 1), (0.1, -0.2, 4.9, 0.8, 0)]:
        b.ico(leaves[li], rr, (x, y, z), scale=(1, 1, 0.85), jitter=0.07, rot=r.uniform(0, 6), subdiv=2)
    return b.build()

def tree_pine(seed=5, name='tree_pine'):
    """Conifer: three stacked faceted cones. ~6.5 m."""
    b = Builder(name, seed)
    b.cone(mat('bark_dk'), 0.24, 0.14, 1.4, (0, 0, 0), segs=5)
    for i, (r1, d, z) in enumerate([(1.9, 2.4, 1.0), (1.5, 2.2, 2.6), (1.0, 2.2, 4.1)]):
        b.cone(mat('pine' if i % 2 == 0 else 'pine_lt'), r1, 0.05, d, (0, 0, z), segs=7, jitter=0.08, rot=i * 0.5)
    return b.build()

def tree_autumn(seed=9, name='tree_autumn'):
    """Tall birch with a golden/rust canopy: the warm accent tree. ~6 m."""
    b = Builder(name, seed); r = b.rng
    b.cone(mat('birch'), 0.20, 0.11, 3.6, (0, 0, 0), segs=5, jitter=0.02)
    b.cone(mat('birch'), 0.07, 0.03, 1.1, (0.08, 0, 2.6), segs=4, tilt=(0.75, 0))
    for (x, y, z, rr, key, s) in [(0, 0, 3.7, 1.35, 'leaf_gold', (1, 1, 1.2)), (0.5, -0.3, 4.9, 0.95, 'leaf_rust', (1, 1, 1.15)),
                                   (-0.6, 0.4, 3.4, 0.85, 'leaf_gold', (1, 1, 1)), (0.7, 0.5, 3.2, 0.7, 'leaf_rust', (1, 1, 1)), (-0.2, 0.1, 5.6, 0.6, 'leaf_gold', (1, 1, 1.1))]:
        b.ico(mat(key), rr, (x, y, z), scale=s, jitter=0.07, rot=r.uniform(0, 6), subdiv=2)
    return b.build()

def bush_round(seed=12, name='bush_round'):
    b = Builder(name, seed); r = b.rng
    for (x, y, rr, key) in [(0, 0, 0.75, 'leaf'), (0.6, 0.25, 0.55, 'leaf_dk'), (-0.55, 0.15, 0.5, 'leaf_lt')]:
        b.ico(mat(key), rr, (x, y, rr * 0.55), scale=(1, 1, 0.8), jitter=0.08, rot=r.uniform(0, 6), subdiv=2)
    return b.build()

def bush_flower(seed=14, name='bush_flower'):
    b = Builder(name, seed); r = b.rng
    b.ico(mat('leaf_dk'), 0.7, (0, 0, 0.42), scale=(1.15, 0.95, 0.75), jitter=0.08, subdiv=2)
    b.ico(mat('leaf'), 0.45, (0.55, -0.2, 0.32), scale=(1, 1, 0.8), jitter=0.1)
    for i in range(9):   # little faceted blossoms poking out of the top
        a = r.uniform(0, 6.28); d = r.uniform(0.15, 0.62)
        z = 0.42 + 0.48 * math.sqrt(max(0.0, 1 - (d / 0.8) ** 2))
        b.cone(mat('flower_pk' if i % 3 else 'flower_wh'), 0.11, 0.0, 0.09, (math.cos(a) * d, math.sin(a) * d * 0.85, z - 0.03), segs=5, rot=r.uniform(0, 6))
    return b.build()

def _rock(name, seed, r, scale, moss=True):
    b = Builder(name, seed)
    res = bmesh.ops.create_icosphere(b.bm, subdivisions=2, radius=r)
    for v in res['verts']:
        v.co += Vector((b.rng.uniform(-0.12, 0.12) for _ in range(3))) * r
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    zmin = min(v.co.z for v in res['verts'])
    for v in res['verts']:
        v.co.z -= zmin + 0.12 * r * scale[2]   # sink a little so it sits in the ground
    bm = b.bm; bm.normal_update()
    i_rock = b.slot(mat('rock')); i_dk = b.slot(mat('rock_dk')); i_moss = b.slot(mat('moss'))
    for f in bm.faces:
        n = f.normal
        f.material_index = i_moss if (moss and n.z > 0.72) else (i_dk if n.z < -0.1 or b.rng.random() < 0.25 else i_rock)
    return b.build()

def rock_boulder(): return _rock('rock_boulder', 21, 0.8, (1.2, 1.0, 0.85))
def rock_slab():    return _rock('rock_slab', 22, 0.9, (1.5, 1.05, 0.42))
def rock_cluster():
    b = Builder('rock_cluster', 23)
    for (x, y, rr, s) in [(0, 0, 0.55, (1, 0.9, 1.25)), (0.6, 0.25, 0.35, (1.1, 1, 0.8)), (-0.45, 0.35, 0.28, (1, 1.1, 0.7))]:
        res = bmesh.ops.create_icosphere(b.bm, subdivisions=1, radius=rr)
        for v in res['verts']:
            v.co += Vector((b.rng.uniform(-0.2, 0.2) for _ in range(3))) * rr
            v.co = Vector((v.co.x * s[0] + x, v.co.y * s[1] + y, v.co.z * s[2] + rr * s[2] * 0.75))
    bm = b.bm; bm.normal_update()
    i_rock = b.slot(mat('rock')); i_dk = b.slot(mat('rock_dk')); i_moss = b.slot(mat('moss'))
    for f in bm.faces:
        f.material_index = i_moss if f.normal.z > 0.75 else (i_dk if b.rng.random() < 0.3 else i_rock)
    return b.build()

def _blade_tuft(name, seed, n, hmin, hmax, spread, tip_key='tuft_tip', base_key='tuft_base', width=0.011):
    """Grass tuft: n bent blades, 3 tris each, vertex-coloured dark base -> light tip. Instanced thousands of times."""
    b = Builder(name, seed); r = b.rng
    base, mid, tip = srgb(PAL[base_key]), srgb(PAL['tuft_mid']), srgb(PAL[tip_key])
    hmax_all = hmax
    def vc(co):
        t = max(0.0, min(1.0, co.z / hmax_all))
        c = [base[k] + (mid[k] - base[k]) * min(1, t * 2) + (tip[k] - mid[k]) * max(0, t * 2 - 1) for k in range(3)]
        return (*c, 1.0)
    m = vcol_mat()
    for i in range(n):
        a = i / n * 6.283 + r.uniform(-0.4, 0.4)
        d = r.uniform(0.0, spread)
        cx, cy = math.cos(a) * d, math.sin(a) * d
        h = r.uniform(hmin, hmax); lean = r.uniform(0.25, 0.55) * h
        face = a + math.pi / 2 + r.uniform(-0.5, 0.5)
        ux, uy = math.cos(face) * width, math.sin(face) * width
        ox, oy = math.cos(a), math.sin(a)
        p0 = (cx - ux, cy - uy, 0); p1 = (cx + ux, cy + uy, 0)
        mx, my = cx + ox * lean * 0.35, cy + oy * lean * 0.35
        p2 = (mx + ux * 0.7, my + uy * 0.7, h * 0.55); p3 = (mx - ux * 0.7, my - uy * 0.7, h * 0.55)
        p4 = (cx + ox * lean, cy + oy * lean, h)
        b.poly(m, [p0, p1, p2, p3, p4], [(0, 1, 2), (0, 2, 3), (3, 2, 4)], vcol=vc)
    return b.build()

def tuft_short(): return _blade_tuft('grass_tuft_short', 31, 7, 0.12, 0.2, 0.06)
def tuft_tall():  return _blade_tuft('grass_tuft_tall', 32, 9, 0.22, 0.38, 0.08)
def tuft_seed():
    """Tall tuft with a few seed heads: sprinkled sparsely for texture."""
    b_ob = _blade_tuft('grass_tuft_seed', 33, 6, 0.2, 0.32, 0.05)
    b = Builder('tmp', 34)
    bm = bmesh.new(); bm.from_mesh(b_ob.data)
    for (x, y, h) in [(0.03, 0.02, 0.44), (-0.04, 0.03, 0.4)]:
        res = bmesh.ops.create_cone(bm, cap_ends=False, segments=3, radius1=0.004, radius2=0.004, depth=h)
        for v in res['verts']: v.co += Vector((x, y, h / 2))
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=0.022, radius2=0.0, depth=0.09)
        for v in res['verts']: v.co += Vector((x, y, h + 0.045))
    col = bm.loops.layers.color.get('Col')
    tipc = (*srgb(PAL['reed_tip']), 1)
    for f in bm.faces:
        if all(l[col][3] == 0 or True for l in f.loops) and f.calc_center_median().z > 0.33:
            for l in f.loops: l[col] = tipc
    bm.to_mesh(b_ob.data); bm.free(); b.bm.free()
    return b_ob

def cup_piece(name='cup'):
    """A real cup set into the green: turf plug (r 0.42) with the 0.25 m hole cut through it, soil collar,
    white liner sunk 2 cm below the surface, dark bottom 0.3 m down. Top of plug = green surface at z=0."""
    b = Builder(name, 41)
    R_HOLE, R_PLUG, SEG = 0.125, 0.42, 24
    def ring(r, z): return [(math.cos(i / SEG * 6.283) * r, math.sin(i / SEG * 6.283) * r, z) for i in range(SEG)]
    def band(m, ra, za, rb, zb):
        pts = ring(ra, za) + ring(rb, zb)
        b.poly(m, pts, [(i, (i + 1) % SEG, SEG + (i + 1) % SEG, SEG + i) for i in range(SEG)])
    band(mat('green'), R_PLUG, -0.004, R_HOLE + 0.012, 0.0)         # turf plug, a hair low at the outside so it blends
    band(mat('green_dk'), R_HOLE + 0.012, 0.0, R_HOLE, -0.006)       # worn rim
    band(mat('soil'), R_HOLE, -0.006, R_HOLE, -0.022)                 # cut soil wall
    band(mat('cup_liner'), R_HOLE, -0.022, R_HOLE - 0.006, -0.024)   # liner lip
    band(mat('cup_liner'), R_HOLE - 0.006, -0.024, R_HOLE - 0.006, -0.30)   # liner wall (faces inward)
    b.poly(mat('cup_dark'), ring(R_HOLE - 0.006, -0.30), [tuple(range(SEG))])  # bottom
    ob = b.build(smooth=True)
    return ob

def flagstick(name='flagstick'):
    """2.4 m stick (sits in the cup bottom: origin at the cup bottom, 0.30 m below the green) + a waving flag."""
    b = Builder(name, 42)
    b.cone(mat('stick'), 0.022, 0.022, 2.0, (0, 0, 0), segs=6)
    b.cone(mat('stick_band'), 0.023, 0.023, 0.25, (0, 0, 2.0), segs=6)
    b.cone(mat('stick'), 0.022, 0.018, 0.45, (0, 0, 2.25), segs=6)
    b.ico(mat('stick'), 0.035, (0, 0, 2.72), subdiv=1)
    # flag: 0.62 x 0.42, 4 columns with a gentle wave, double sided
    cols, W, H, top = 5, 0.62, 0.42, 2.68
    pts = []
    for i in range(cols):
        t = i / (cols - 1); x = t * W
        y = 0.06 * math.sin(t * 3.4) * t
        pts += [(x + 0.02, y, top - H - 0.04 * t), (x + 0.02, y, top - 0.02 * t)]
    faces = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(cols - 1)]
    b.poly(mat('flag', double=True), pts, faces)
    return b.build()

def bunker_lip(name='bunker_lip'):
    """A 2.5 m curved bunker lip: turf overhang + exposed soil face dropping to sand. Laid along a bunker edge."""
    b = Builder(name, 51)
    prof = [  # (outward offset m, z, key): from the grass side inward to the sand
        (0.45, 0.0, 'rough'), (0.10, 0.06, 'fairway'), (-0.02, 0.04, 'lip'), (-0.06, -0.26, 'sand_dk'), (-0.45, -0.36, 'sand')]
    N, R, ANG = 7, 4.0, 2.5 / 4.0
    pts = []
    for i in range(N):
        a = -ANG / 2 + ANG * i / (N - 1)
        for (off, z, _) in prof:
            rr = R + off
            pts.append((math.sin(a) * rr, math.cos(a) * rr - R, z))
    P = len(prof)
    for k in range(P - 1):
        faces = [(i * P + k, i * P + k + 1, (i + 1) * P + k + 1, (i + 1) * P + k) for i in range(N - 1)]
        b.poly(mat(['rough', 'fairway', 'lip', 'sand_dk'][k]), pts, faces)
    return b.build()

def reed_clump(name='reed_clump'):
    b = Builder(name, 61); r = b.rng
    base, tip = srgb(PAL['tuft_base']), srgb(PAL['reed_tip'])
    H = 1.3
    def vc(co):
        t = max(0, min(1, co.z / H)); return (*[base[k] + (tip[k] - base[k]) * t for k in range(3)], 1)
    m = vcol_mat()
    for i in range(11):
        a = r.uniform(0, 6.28); d = r.uniform(0, 0.22); cx, cy = math.cos(a) * d, math.sin(a) * d
        h = r.uniform(0.7, H); w = 0.03; lean = r.uniform(0.05, 0.3)
        f = r.uniform(0, 6.28); ux, uy = math.cos(f) * w, math.sin(f) * w
        b.poly(m, [(cx - ux, cy - uy, 0), (cx + ux, cy + uy, 0), (cx + math.cos(a) * lean, cy + math.sin(a) * lean, h)], [(0, 1, 2)], vcol=vc)
    for (x, y, h) in [(0.05, 0.0, 1.25), (-0.1, 0.08, 1.1), (0.12, -0.1, 0.95)]:
        b.cone(mat('reed'), 0.012, 0.01, h, (x, y, 0), segs=4)
        b.cone(mat('cattail'), 0.04, 0.035, 0.2, (x, y, h - 0.25), segs=5)
    return b.build()

def lily_pad(name='lily_pad', flower=True):
    b = Builder(name, 71); r = b.rng
    SEG, R = 12, 0.32
    pts = [(0, 0, 0.01)]
    for i in range(SEG + 1):
        a = 0.35 + (6.283 - 0.7) * i / SEG   # a notch cut out of the pad
        pts.append((math.cos(a) * R * r.uniform(0.95, 1.03), math.sin(a) * R, 0.0))
    b.poly(mat('lily'), pts, [(0, i, i + 1) for i in range(1, SEG + 1)])
    if flower:
        for i in range(6):
            a = i / 6 * 6.283
            b.cone(mat('flower_pk' if i % 2 else 'flower_wh'), 0.05, 0.0, 0.07, (math.cos(a) * 0.05 - 0.08, math.sin(a) * 0.05, 0.005), segs=4, tilt=(math.sin(a) * 0.5, -math.cos(a) * 0.5))
        b.cone(mat('flower_yl'), 0.025, 0.0, 0.05, (-0.08, 0, 0.01), segs=5)
    return b.build()

KIT = [  # (file stem, builder, label)
    ('tree_round', tree_round, 'Broadleaf tree'),
    ('tree_pine', tree_pine, 'Pine'),
    ('tree_autumn', tree_autumn, 'Golden birch'),
    ('bush_round', bush_round, 'Round bush'),
    ('bush_flower', bush_flower, 'Flower bush'),
    ('rock_boulder', rock_boulder, 'Mossy boulder'),
    ('rock_slab', rock_slab, 'Flat slab'),
    ('rock_cluster', rock_cluster, 'Rock cluster'),
    ('grass_tuft_short', tuft_short, 'Tuft, short'),
    ('grass_tuft_tall', tuft_tall, 'Tuft, tall'),
    ('grass_tuft_seed', tuft_seed, 'Tuft, seed heads'),
    ('cup', cup_piece, 'Cup (set into green)'),
    ('flagstick', flagstick, 'Flagstick + flag'),
    ('bunker_lip', bunker_lip, 'Bunker lip'),
    ('reed_clump', reed_clump, 'Reed clump'),
    ('lily_pad', lily_pad, 'Lily pad'),
]

# ───────── Sky, sun, render ─────────
def setup_world(sun_dir, strength=1.0, clouds=True):
    """Warm late-afternoon sky: gold horizon -> peach -> soft blue zenith, soft clouds, a glow around the sun.
    The same sky lights the scene (cool fill), the sun light adds the warm key."""
    scene = bpy.context.scene
    world = bpy.data.worlds.new('cozy_sky'); scene.world = world; world.use_nodes = True
    nt = world.node_tree; N = nt.nodes; L = nt.links
    bg = N['Background']
    tc = N.new('ShaderNodeTexCoord')
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Generated'], sep.inputs['Vector'])
    ramp = N.new('ShaderNodeValToRGB'); cr = ramp.color_ramp
    stops = [(0.0, 'sky_horizon'), (0.06, 'sky_low'), (0.28, 'sky_mid'), (0.75, 'sky_top')]
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (*lin(PAL[stops[0][1]]), 1)
    cr.elements[1].position, cr.elements[1].color = stops[-1][0], (*lin(PAL[stops[-1][1]]), 1)
    for p, k in stops[1:-1]:
        e = cr.elements.new(p); e.color = (*lin(PAL[k]), 1)
    # below the horizon: keep warm haze (Generated Z < 0 -> clamps to the horizon colour)
    L.new(sep.outputs['Z'], ramp.inputs['Fac'])
    col = ramp.outputs['Color']
    if clouds:
        # soft clouds: noise on the direction, squashed toward the horizon, only above it
        vm = N.new('ShaderNodeVectorMath'); vm.operation = 'MULTIPLY'; vm.inputs[1].default_value = (1.0, 1.0, 3.2)
        L.new(tc.outputs['Generated'], vm.inputs[0])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.2; nz.inputs['Detail'].default_value = 3.0
        nz.inputs['Roughness'].default_value = 0.55
        L.new(vm.outputs['Vector'], nz.inputs['Vector'])
        cl = N.new('ShaderNodeMapRange'); cl.inputs['From Min'].default_value = 0.55; cl.inputs['From Max'].default_value = 0.72
        L.new(nz.outputs['Fac'], cl.inputs['Value'])
        band = N.new('ShaderNodeMapRange'); band.inputs['From Min'].default_value = 0.02; band.inputs['From Max'].default_value = 0.12
        L.new(sep.outputs['Z'], band.inputs['Value'])
        fade = N.new('ShaderNodeMapRange'); fade.inputs['From Min'].default_value = 0.65; fade.inputs['From Max'].default_value = 0.3
        L.new(sep.outputs['Z'], fade.inputs['Value'])
        m1 = N.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; L.new(cl.outputs['Result'], m1.inputs[0]); L.new(band.outputs['Result'], m1.inputs[1])
        m2 = N.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; L.new(m1.outputs['Value'], m2.inputs[0]); L.new(fade.outputs['Result'], m2.inputs[1])
        m3 = N.new('ShaderNodeMath'); m3.operation = 'MULTIPLY'; m3.inputs[1].default_value = 0.85; L.new(m2.outputs['Value'], m3.inputs[0])
        # cloud colour: lit cream on top, rosy underneath (by noise value)
        ccol = N.new('ShaderNodeMix'); ccol.data_type = 'RGBA'
        ccol.inputs['A'].default_value = (*lin(PAL['cloud_shade']), 1); ccol.inputs['B'].default_value = (*lin(PAL['cloud']), 1)
        cs = N.new('ShaderNodeMapRange'); cs.inputs['From Min'].default_value = 0.6; cs.inputs['From Max'].default_value = 0.85
        L.new(nz.outputs['Fac'], cs.inputs['Value']); L.new(cs.outputs['Result'], ccol.inputs['Factor'])
        mix = N.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        L.new(m3.outputs['Value'], mix.inputs['Factor']); L.new(col, mix.inputs['A']); L.new(ccol.outputs['Result'], mix.inputs['B'])
        col = mix.outputs['Result']
    # sun glow
    sd = Vector(sun_dir).normalized()
    dp = N.new('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; dp.inputs[1].default_value = sd
    L.new(tc.outputs['Generated'], dp.inputs[0])
    pw = N.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 24.0; pw.use_clamp = True
    cl0 = N.new('ShaderNodeMath'); cl0.operation = 'MAXIMUM'; cl0.inputs[1].default_value = 0.0
    L.new(dp.outputs['Value'], cl0.inputs[0]); L.new(cl0.outputs['Value'], pw.inputs[0])
    pwm = N.new('ShaderNodeMath'); pwm.operation = 'MULTIPLY'; pwm.inputs[1].default_value = 0.8; L.new(pw.outputs['Value'], pwm.inputs[0])
    glow = N.new('ShaderNodeMix'); glow.data_type = 'RGBA'; glow.inputs['B'].default_value = (*[c * 1.6 for c in lin(PAL['sun'])], 1)
    L.new(pwm.outputs['Value'], glow.inputs['Factor']); L.new(col, glow.inputs['A'])
    L.new(glow.outputs['Result'], bg.inputs['Color'])
    # what the camera sees vs what lights the scene
    lp = N.new('ShaderNodeLightPath'); light_bg = N.new('ShaderNodeBackground')
    light_bg.inputs['Color'].default_value = (*lin('#B9CCE0'), 1); light_bg.inputs['Strength'].default_value = strength
    bg.inputs['Strength'].default_value = 1.0
    mixs = N.new('ShaderNodeMixShader')
    L.new(lp.outputs['Is Camera Ray'], mixs.inputs['Fac']); L.new(light_bg.outputs['Background'], mixs.inputs[1]); L.new(bg.outputs['Background'], mixs.inputs[2])
    L.new(mixs.outputs['Shader'], N['World Output'].inputs['Surface'])
    return world

def add_sun(elev_deg=28, azim_deg=-35, energy=4.2):
    """Warm low sun. azim: direction the light comes FROM, degrees around Z (0 = from +Y)."""
    bpy.ops.object.light_add(type='SUN'); sun = bpy.context.object
    sun.data.energy = energy; sun.data.color = lin('#FFE2BC'); sun.data.angle = math.radians(3.5)
    el, az = math.radians(elev_deg), math.radians(azim_deg)
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))  # toward the sun
    sun.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    return sun, d

def setup_render(out, samples=32, res=(1600, 900)):
    scene = bpy.context.scene
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: scene.render.engine = eng; break
        except Exception: pass
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.eevee.taa_render_samples = samples
    try: scene.eevee.use_shadows = True
    except Exception: pass
    try:
        scene.eevee.use_raytracing = True
        scene.eevee.ray_tracing_options.resolution_scale = '2'
    except Exception: pass
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = out

def look_at(cam, target):
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
