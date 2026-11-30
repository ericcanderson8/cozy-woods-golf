# Dressed hole 1 in Cozy Woods, built from the real hole data (features/03-hole-flow/holes/hole-1.json).
# Run: Blender -b --python build_hole.py -- <look-dev dir> <base|island> <view,view,...>
#   base views:   tee, overview, green
#   island views: island_overview, island_approach
# Coordinates: game (x, y-up, z) -> Blender (X=x, Y=-z, Z=y). 1 unit = 1 m.
import bpy, bmesh, sys, os, math, json, random
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.join(os.path.dirname(__file__), '..')
VARIANT = argv[1] if len(argv) > 1 else 'base'
VIEWS = (argv[2] if len(argv) > 2 else ('tee,overview,green' if VARIANT == 'base' else 'island_overview,island_approach')).split(',')
SAMPLES = int(os.environ.get('SAMPLES', '32'))
ISLAND = VARIANT == 'island'
OUT_DIR = os.path.join(ROOT, 'renders'); os.makedirs(OUT_DIR, exist_ok=True)
HOLE = os.path.normpath(os.path.join(ROOT, '..', '..', 'features', '03-hole-flow', 'holes', 'hole-1.json'))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = random.Random(7); nprng = np.random.default_rng(7)

# ───────── hole data ─────────
hole = json.load(open(HOLE)); T = hole['terrain']
NX, NZ = T['size']; SP = T['spacing']; X0, Z0 = T['origin']
X1, Z1 = X0 + NX * SP, Z0 + NZ * SP
HD = np.array(T['heights'], dtype=np.float64).reshape(NZ + 1, NX + 1)    # HD[j, i] at (X0 + i SP, Z0 + j SP)
SD = np.array(list(T['surfaces'])).reshape(NZ, NX)                        # SD[j, i] for the cell centred at (X0+(i+.5)SP, Z0+(j+.5)SP)
TEE = hole['tee']; CUP = hole['cup']

def ss(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

def data_h(x, z):
    fi = np.clip((np.asarray(x, float) - X0) / SP, 0, NX - 1e-9); fj = np.clip((np.asarray(z, float) - Z0) / SP, 0, NZ - 1e-9)
    i = np.floor(fi).astype(int); j = np.floor(fj).astype(int); u = fi - i; v = fj - j
    return (HD[j, i] * (1 - u) * (1 - v) + HD[j, i + 1] * u * (1 - v) + HD[j + 1, i] * (1 - u) * v + HD[j + 1, i + 1] * u * v)

def out_dist(x, z):
    dx = np.maximum(np.maximum(X0 - x, x - X1), 0); dz = np.maximum(np.maximum(Z0 - z, z - Z1), 0)
    return np.hypot(dx, dz)

def base_h(x, z):
    """Exact data heights inside the hole; outside it the woods keep rising gently into rolling hills."""
    x = np.asarray(x, float); z = np.asarray(z, float)
    d = out_dist(x, z)
    hills = 0.9 * (np.sin(x * 0.13 + z * 0.07) + np.cos(x * 0.05 - z * 0.17)) + 0.5 * np.sin(x * 0.31 - z * 0.23)
    return data_h(x, z) + 0.11 * d + 1.4 * ss(d / 14) + hills * ss(d / 10) * 0.8

# island concept: moat around the raised green plateau
G_ELL = (41.0, 0.0, 6.5 + 2.2, 5.5 + 2.2)       # green + bank ellipse from make-holes.mjs
WATER_Y = -0.35
def ell(x, z, e=G_ELL): return np.hypot((x - e[0]) / e[2], (z - e[1]) / e[3])
def world_h(x, z):
    h = base_h(x, z)
    if not ISLAND: return h
    de = ell(x, z)
    bed = WATER_Y - 0.9
    top = np.where(de < 1.0, h, h)
    drop = ss((de - 0.98) / 0.13)                                   # island cliff 0.98 -> 1.11
    rise = ss((de - 1.48) / 0.3)                                    # far bank 1.48 -> 1.78
    hb = top * (1 - drop) + bed * drop
    hb = np.where(de > 1.48, bed * (1 - rise) + h * rise, hb)
    return np.where(de < 1.8, hb, h)

def gpos(x, z, lift=0.0):
    return Vector((float(x), float(-z), float(world_h(x, z)) + lift))

# ───────── surface cells over the textured region ─────────
TX0, TX1, TZ0, TZ1 = -12.0, 58.0, -18.0, 18.0          # textured (detailed) region, game coords
CNX, CNZ = int((TX1 - TX0) / SP), int((TZ1 - TZ0) / SP)
cx = TX0 + (np.arange(CNX) + 0.5) * SP; cz = TZ0 + (np.arange(CNZ) + 0.5) * SP
CZ, CX = np.meshgrid(cz, cx, indexing='ij')
cells = np.full((CNZ, CNX), 'R')
oi, oj = int((X0 - TX0) / SP), int((Z0 - TZ0) / SP)
cells[oj:oj + NZ, oi:oi + NX] = SD
if ISLAND:
    de = ell(CX, CZ)
    ch = world_h(CX, CZ)
    cells = np.where((de < 1.0) & (cells != 'G'), 'F', cells)       # mown collar on the island top
    cells = np.where((de >= 0.98) & (de < 1.2), 'K', cells)          # rocky island cliff
    cells = np.where((de >= 1.0) & (de < 1.9) & (cells == 'S'), 'R', cells)   # the old bunker is under water now
    cells = np.where((de >= 0.98) & (ch < WATER_Y + 0.02), 'W', cells)
    cells = np.where((de >= 1.2) & (de < 1.9) & (cells == 'F') & (ch > WATER_Y), 'R', cells)

# ───────── smooth masks: blurred cell indicators, thresholded at 0.5 → curved outlines ─────────
PPM = 40                                                # texels per metre (2.5 cm)
PW, PH = int((TX1 - TX0) * PPM), int((TZ1 - TZ0) * PPM)
px = TX0 + (np.arange(PW) + 0.5) / PPM                  # game x per texel column
pY = -TZ1 + (np.arange(PH) + 0.5) / PPM                 # Blender Y per texel row (row 0 = bottom = most +z)
pz = -pY                                                # game z per texel row

def axis_matrix(coords, c0, n, sigma, sub=4):
    ns = n * sub; ds = SP / sub
    N = np.zeros((ns, n), np.float32); N[np.arange(ns), np.arange(ns) // sub] = 1
    k = np.arange(ns); G = np.exp(-0.5 * ((k[:, None] - k[None, :]) * ds / sigma) ** 2).astype(np.float32); G /= G.sum(1, keepdims=True)
    f = np.clip((coords - c0) / ds - 0.5, 0, ns - 1); i0 = np.floor(f).astype(int); t = (f - i0).astype(np.float32); i1 = np.minimum(i0 + 1, ns - 1)
    B = np.zeros((len(coords), ns), np.float32); r = np.arange(len(coords))
    np.add.at(B, (r, i0), 1 - t); np.add.at(B, (r, i1), t)
    return B @ G @ N

MATS_CACHE = {}
def field(code, sigma=0.3):
    key = (code, sigma)
    if key not in MATS_CACHE:
        Ax = axis_matrix(px, TX0, CNX, sigma); Az = axis_matrix(pz, TZ0, CNZ, sigma)
        I = np.isin(cells, list(code)).astype(np.float32)
        MATS_CACHE[key] = Az @ I @ Ax.T
    return MATS_CACHE[key]

def step(f, lo=0.44, hi=0.56): return ss((f - lo) / (hi - lo))

# how far the drawn edge strays from the physics grid edge
def deviation_cm(code, sigma=0.3, thr=0.5):
    sm = field(code, sigma) > thr
    ci = np.clip(((px - TX0) / SP).astype(int), 0, CNX - 1); cj = np.clip(((pz - TZ0) / SP).astype(int), 0, CNZ - 1)
    raw = np.isin(cells, list(code))[cj][:, ci]
    wrong = sm != raw
    if not wrong.any(): return 0.0, 0.0
    ok = ~wrong; dist = np.zeros(wrong.shape, np.int16); reach = ok.copy()
    for it in range(1, 80):
        grown = reach.copy()
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)): grown |= np.roll(reach, sh, axis=ax)
        newly = grown & ~reach; dist[newly] = it; reach = grown
        if reach.all(): break
    return float(dist.max()) / PPM * 100, float(wrong.mean() * 100)

# ───────── colour map ─────────
PXg, PZg = np.meshgrid(px, pz)
def vnoise(x, z, wl, seed):
    """Smooth value noise in [-1, 1] (random lattice every wl metres, smoothstep-interpolated)."""
    tab = np.random.default_rng(seed).uniform(-1, 1, (257, 257)).astype(np.float32)
    fx = x / wl + 1000.3; fz = z / wl + 1000.7
    ix = np.floor(fx).astype(np.int64); iz = np.floor(fz).astype(np.int64)
    tx = fx - ix; tz = fz - iz; tx = tx * tx * (3 - 2 * tx); tz = tz * tz * (3 - 2 * tz)
    a = tab[iz % 257, ix % 257]; b = tab[iz % 257, (ix + 1) % 257]; c = tab[(iz + 1) % 257, ix % 257]; d = tab[(iz + 1) % 257, (ix + 1) % 257]
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz

def noise2(x, z, seed, scales):
    n = np.zeros_like(x, dtype=np.float32)
    for k, (wl, amp) in enumerate(scales):
        n += amp * vnoise(x, z, wl, seed * 31 + k)
    return n / max(1e-6, sum(a for _, a in scales) * 0.6)

def col(key): return np.array(C.srgb(C.PAL[key]), np.float32)
def mix(a, b, t): t = t[..., None]; return a * (1 - t) + b * t

def rough_colour(x, z, extra_dark=None):
    n = noise2(x, z, 1, [(16, 1.0), (6, 0.6), (2.3, 0.22)])
    c = mix(np.broadcast_to(col('rough'), x.shape + (3,)), np.broadcast_to(col('rough_lt'), x.shape + (3,)), ss(n * 1.6 + 0.5))
    c = mix(c, np.broadcast_to(col('rough_dk'), x.shape + (3,)), ss(-n * 1.8 - 0.1) * 0.8)
    return c

def build_colour_map():
    x, z = PXg, PZg
    img = rough_colour(x, z)
    # first cut around the fairway (narrow, a touch lighter than the rough)
    fw = field('F', 1.0); fw_wide = field('F', 1.2)   # wider blur: straight edges stay put, square corners become curves
    img = mix(img, np.broadcast_to(mix(col('rough_lt')[None], col('fairway_dk')[None], np.array([0.5]))[0], img.shape), step(fw_wide, 0.14, 0.2) * 0.8)
    # fairway: mowing stripes along the line of play + gentle patches
    stripe = ss(np.sin(z * math.pi / 2.2) * 3 + 0.5)
    fwc = mix(np.broadcast_to(col('fairway_dk'), img.shape), np.broadcast_to(col('fairway_lt'), img.shape), stripe * 0.75 + 0.1)
    pn = noise2(x, z, 2, [(11, 1.0), (4, 0.5)])
    fwc = fwc * (1 + 0.06 * pn)[..., None]
    img = mix(img, fwc, step(fw))
    # sand-coloured lip line + sand (darker toward the edge, faint speckle)
    sf = field('S', 0.8)
    sandc = mix(np.broadcast_to(col('sand_dk'), img.shape), np.broadcast_to(col('sand'), img.shape), ss((sf - 0.5) / 0.3))
    sandc = sandc * (1 + 0.035 * noise2(x, z, 3, [(0.7, 1.0), (0.25, 0.8)]))[..., None]
    # green + fringe
    gf = field('G', 0.6); gw = field('G', 1.0)
    fringe = step(gw, 0.26, 0.31) * (1 - step(gf))
    frc = col('fringe') * (1 + 0.04 * noise2(x, z, 4, [(3, 1.0)]))[..., None]
    img = mix(img, frc, fringe * (1 - step(sf, 0.3, 0.4)))
    gs = ss(np.sin((x * 0.8 + z * 0.6) * math.pi / 1.4) * 2.5 + 0.5)       # subtle diagonal stripes
    grc = mix(np.broadcast_to(col('green_dk'), img.shape), np.broadcast_to(col('green_lt'), img.shape), gs * 0.6 + 0.2)
    grc = grc * (1 + 0.025 * noise2(x, z, 5, [(6, 1.0), (2, 0.6)]))[..., None]
    img = mix(img, grc, step(gf))
    img = mix(img, np.broadcast_to(col('lip'), img.shape), step(sf, 0.31, 0.37) * (1 - step(sf, 0.45, 0.51)))
    img = mix(img, sandc, step(sf, 0.45, 0.51))
    # rock and water bed
    kf = field('K', 0.3)
    rn = noise2(x, z, 6, [(2.5, 1), (0.9, 0.6)])
    rkc = mix(np.broadcast_to(col('rock'), img.shape), np.broadcast_to(col('rock_dk'), img.shape), ss(-rn * 3))
    rkc = mix(rkc, np.broadcast_to(col('soil'), img.shape), ss(noise2(x, z, 7, [(1.6, 1)]) * 3 - 0.2) * 0.55)
    rkc = mix(rkc, np.broadcast_to(col('moss'), img.shape), ss(rn * 2.5 - 0.3))
    img = mix(img, rkc, step(kf))
    wf = field('W', 0.3)
    img = mix(img, np.broadcast_to(col('bed'), img.shape), step(wf, 0.2, 0.6))
    # fine grain everywhere (reads in close-ups, invisible from afar)
    grain = nprng.normal(0, 1, img.shape[:2]).astype(np.float32)
    grain = (grain + np.roll(grain, 1, 0) + np.roll(grain, 1, 1)) / 3
    img = img * (1 + 0.035 * grain)[..., None]
    masks = dict(fw=step(fw), gf=step(gf), sf=step(sf, 0.35, 0.45), wf=step(wf, 0.3, 0.5), kf=step(kf), fringe=fringe, fw_wide=step(fw_wide, 0.14, 0.2))
    return np.clip(img, 0, 1), masks

img, MASK = build_colour_map()

def make_image(name, arr, path=None):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = arr
    im.pixels.foreach_set(rgba.ravel()); im.update()
    if path:
        im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    return im
tag = 'island' if ISLAND else 'base'
inner_img = make_image('inner', img, os.path.join(OUT_DIR, f'hole1-{tag}-colourmap.png'))

# outer woods texture (whole mesh) at 8 px/m
MX0, MX1, MY0, MY1 = -40.0, 92.0, -45.0, 45.0
OP = 8
ox = MX0 + (np.arange(int((MX1 - MX0) * OP)) + 0.5) / OP; oY = MY0 + (np.arange(int((MY1 - MY0) * OP)) + 0.5) / OP
OXg, OZg = np.meshgrid(ox, -oY)
oimg = rough_colour(OXg, OZg)
far = ss((out_dist(OXg, OZg) - 4) / 14)[..., None]
oimg = oimg * (1 - far) + (np.array(C.srgb(C.PAL['forest']))[None, None] * (1 + 0.08 * noise2(OXg, OZg, 9, [(9, 1), (3, 0.5)]))[..., None]) * far
outer_img = make_image('outer', np.clip(oimg, 0, 1))

def terrain_mat(name, im):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; t.interpolation = 'Linear'; t.extension = 'EXTEND'
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.95
    try: b.inputs['Specular IOR Level'].default_value = 0.2
    except Exception: pass
    return m

# ───────── terrain mesh ─────────
gx = np.arange(MX0, MX1 + 1e-6, SP); gY = np.arange(MY0, MY1 + 1e-6, SP)
GXv, GYv = np.meshgrid(gx, gY)
GZv = world_h(GXv, -GYv)
nxv, nyv = len(gx), len(gY)
verts = np.stack([GXv.ravel(), GYv.ravel(), GZv.ravel()], 1)
ii, jj = np.meshgrid(np.arange(nxv - 1), np.arange(nyv - 1))
a = (jj * nxv + ii).ravel(); quads = np.stack([a, a + 1, a + 1 + nxv, a + nxv], 1)
me = bpy.data.meshes.new('terrain')
me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
me.loops.add(quads.size); me.loops.foreach_set('vertex_index', quads.ravel().astype(np.int32))
me.polygons.add(len(quads)); me.polygons.foreach_set('loop_start', (np.arange(len(quads)) * 4).astype(np.int32))
me.polygons.foreach_set('loop_total', np.full(len(quads), 4, np.int32))
me.update(calc_edges=True)
cen = verts[quads].mean(1)
inner = (cen[:, 0] > TX0 + 0.5) & (cen[:, 0] < TX1 - 0.5) & (cen[:, 1] > -TZ1 + 0.5) & (cen[:, 1] < -TZ0 - 0.5)
me.polygons.foreach_set('material_index', (~inner).astype(np.int32))
lv = verts[quads.ravel()]
fin = np.repeat(inner, 4)
u = np.where(fin, (lv[:, 0] - TX0) / (TX1 - TX0), (lv[:, 0] - MX0) / (MX1 - MX0))
v = np.where(fin, (lv[:, 1] + TZ1) / (TZ1 - TZ0), (lv[:, 1] - MY0) / (MY1 - MY0))
uvl = me.uv_layers.new(name='UV'); uvl.data.foreach_set('uv', np.stack([u, v], 1).astype(np.float32).ravel())
me.materials.append(terrain_mat('terrain_inner', inner_img)); me.materials.append(terrain_mat('terrain_outer', outer_img))
me.polygons.foreach_set('use_smooth', np.ones(len(quads), bool))
terrain = bpy.data.objects.new('terrain', me); scene.collection.objects.link(terrain)

# ───────── the real cup: cut a 0.25 m hole and set the liner in it ─────────
cup_x, cup_z = CUP
cupP = gpos(cup_x, cup_z)
e = 0.15
nrm = Vector((-(float(world_h(cup_x + e, cup_z)) - float(world_h(cup_x - e, cup_z))) / (2 * e),
              (float(world_h(cup_x, cup_z - e)) - float(world_h(cup_x, cup_z + e))) / (2 * e) * -1, 1)).normalized()
# (Blender Y = -z, so dh/dY = -dh/dz)
nrm = Vector((-(float(world_h(cup_x + e, cup_z)) - float(world_h(cup_x - e, cup_z))) / (2 * e),
              -((float(world_h(cup_x, cup_z - e)) - float(world_h(cup_x, cup_z + e))) / (2 * e)), 1)).normalized()
tilt = Vector((0, 0, 1)).rotation_difference(nrm).to_matrix().to_4x4()
bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.137, depth=1.0, location=cupP)
cutter = bpy.context.object; cutter.matrix_world = Matrix.Translation(cupP) @ tilt; cutter.hide_render = True
mod = terrain.modifiers.new('cup_cut', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = cutter; mod.solver = 'EXACT'
cup = C.cup_piece('cup')
# drop the turf plug (the terrain is the turf here); keep rim, soil wall, liner, bottom
bm = bmesh.new(); bm.from_mesh(cup.data)
green_idx = [i for i, m in enumerate(cup.data.materials) if m.name == 'cw_green']
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in green_idx], context='FACES')
bm.to_mesh(cup.data); bm.free()
cup.matrix_world = Matrix.Translation(cupP + nrm * 0.001) @ tilt
flag = C.flagstick('flagstick'); flag.matrix_world = Matrix.Translation(cupP - nrm * 0.30) @ Matrix.Rotation(math.radians(-60), 4, 'Z')

def ball(x, z, r=0.05):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=r, location=gpos(x, z, r))
    o = bpy.context.object; o.data.materials.append(C.mat('ball', rough=0.35, spec=0.5)); bpy.ops.object.shade_smooth(); return o
ball(cup_x - 0.42, cup_z + 0.3)
ball(TEE[0] + 0.05, TEE[1])

# tee markers: two little log rounds either side of the tee
for zz in (-1.6, 1.6):
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.12, depth=0.26, location=gpos(TEE[0] + 0.6, zz, 0.1))
    o = bpy.context.object; o.data.materials.append(C.mat('wood'))
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.1, depth=0.01, location=gpos(TEE[0] + 0.6, zz, 0.235))
    o = bpy.context.object; o.data.materials.append(C.mat('sand'))

# ───────── grass tufts in the rough (one instanced-style mesh, built with numpy) ─────────
roughness_ok = None
def sample_mask(x, z):
    """1 where the colour map says plain rough (no fairway, first cut, green, fringe, sand, water, rock)."""
    ci = np.clip(((x - TX0) * PPM).astype(int), 0, PW - 1); ri = np.clip(((-z + TZ1) * PPM).astype(int), 0, PH - 1)
    inside = (x > TX0) & (x < TX1) & (z > TZ0) & (z < TZ1)
    occ = np.maximum.reduce([MASK['fw_wide'], MASK['gf'], MASK['fringe'], MASK['sf'], MASK['wf'], MASK['kf']])
    occ_wide = occ
    val = np.where(inside, 1 - occ_wide[ri, ci], 1.0)
    return val

def tuft_templates():
    """(verts, tris, t_height) for three tuft styles, mirroring kit K9-K11 (blades: 3 tris)."""
    out = []
    for (n, hmin, hmax, spread, seed) in [(7, 0.12, 0.2, 0.06, 31), (9, 0.22, 0.38, 0.08, 32), (6, 0.2, 0.32, 0.05, 33)]:
        r = random.Random(seed); V = []; F = []
        for i in range(n):
            a = i / n * 6.283 + r.uniform(-0.4, 0.4); d = r.uniform(0, spread)
            cx_, cy_ = math.cos(a) * d, math.sin(a) * d; h = r.uniform(hmin, hmax); lean = r.uniform(0.25, 0.55) * h
            face = a + math.pi / 2 + r.uniform(-0.5, 0.5); w = 0.011
            ux, uy = math.cos(face) * w, math.sin(face) * w; ox, oy = math.cos(a), math.sin(a)
            mx, my = cx_ + ox * lean * 0.35, cy_ + oy * lean * 0.35
            b0 = len(V)
            V += [(cx_ - ux, cy_ - uy, 0), (cx_ + ux, cy_ + uy, 0), (mx + ux * .7, my + uy * .7, h * .55), (mx - ux * .7, my - uy * .7, h * .55), (cx_ + ox * lean, cy_ + oy * lean, h)]
            F += [(b0, b0 + 1, b0 + 2), (b0, b0 + 2, b0 + 3), (b0 + 3, b0 + 2, b0 + 4)]
        out.append((np.array(V, np.float32), np.array(F, np.int32), hmax))
    return out

def scatter_tufts():
    # candidates: dense in and near the hole, thinning out into the woods
    pts = []
    for (xa, xb, za, zb, dens) in [(X0, X1, Z0, Z1, 14), (-26, 70, -32, 32, 3.5)]:
        n = int((xb - xa) * (zb - za) * dens)
        x = nprng.uniform(xa, xb, n); z = nprng.uniform(za, zb, n)
        if dens < 10:
            keep = out_dist(x, z) > 0; x, z = x[keep], z[keep]
            keep = nprng.random(len(x)) < 1 - ss((out_dist(x, z) - 6) / 14) * 0.8; x, z = x[keep], z[keep]
        pts.append((x, z))
    x = np.concatenate([p[0] for p in pts]); z = np.concatenate([p[1] for p in pts])
    keep = nprng.random(len(x)) < sample_mask(x, z) ** 2
    x, z = x[keep], z[keep]
    if ISLAND:
        keep = world_h(x, z) > WATER_Y + 0.08; x, z = x[keep], z[keep]
    # keep the tee camera's foreground a little clearer so the tee reads
    keep = ~((x < 1) & (np.abs(z) < 2.6)); x, z = x[keep], z[keep]
    n = len(x)
    var = nprng.choice(3, n, p=[0.5, 0.38, 0.12])
    temps = tuft_templates()
    allV, allF, allC = [], [], []
    base, mid, tip = (np.array(C.srgb(C.PAL[k])) for k in ('tuft_base', 'tuft_mid', 'tuft_tip'))
    off = 0
    for k, (V, F, hmax) in enumerate(temps):
        sel = var == k; m = sel.sum()
        if m == 0: continue
        yaw = nprng.uniform(0, 2 * math.pi, m); sc = nprng.uniform(0.85, 1.6, m)
        c, s = np.cos(yaw), np.sin(yaw)
        vx = V[None, :, 0] * c[:, None] - V[None, :, 1] * s[:, None]
        vy = V[None, :, 0] * s[:, None] + V[None, :, 1] * c[:, None]
        X = x[sel][:, None] + vx * sc[:, None]; Y = -z[sel][:, None] + vy * sc[:, None]
        Z = world_h(x[sel], z[sel])[:, None] + V[None, :, 2] * sc[:, None] * nprng.uniform(0.8, 1.2, m)[:, None] - 0.01
        allV.append(np.stack([X, Y, Z], -1).reshape(-1, 3))
        allF.append((F[None] + (np.arange(m) * len(V))[:, None, None] + off).reshape(-1, 3))
        t = np.clip(V[:, 2] / hmax, 0, 1)
        vc = np.where(t[:, None] < 0.5, base + (mid - base) * (t[:, None] * 2), mid + (tip - mid) * (t[:, None] * 2 - 1))
        tint = nprng.uniform(0.82, 1.15, m)[:, None, None] * np.array([1, 1, 1])[None, None]
        warm = (nprng.random(m) < 0.15)[:, None, None] * np.array([0.12, 0.05, -0.06])[None, None]   # a few sun-dried tufts
        allC.append(np.clip(vc[None] * tint + warm, 0, 1).reshape(-1, 3))
        off += m * len(V)
    Vv = np.concatenate(allV).astype(np.float32); Ff = np.concatenate(allF).astype(np.int32); Cc = np.concatenate(allC)
    me = bpy.data.meshes.new('rough_tufts')
    me.vertices.add(len(Vv)); me.vertices.foreach_set('co', Vv.ravel())
    me.loops.add(Ff.size); me.loops.foreach_set('vertex_index', Ff.ravel())
    me.polygons.add(len(Ff)); me.polygons.foreach_set('loop_start', (np.arange(len(Ff)) * 3).astype(np.int32))
    me.polygons.foreach_set('loop_total', np.full(len(Ff), 3, np.int32))
    me.update(calc_edges=True)
    lin = np.where(Cc <= 0.04045, Cc / 12.92, ((Cc + 0.055) / 1.055) ** 2.4)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    rgba = np.ones((len(Vv), 4), np.float32); rgba[:, :3] = lin
    attr.data.foreach_set('color', rgba.ravel())
    me.materials.append(C.vcol_mat())
    o = bpy.data.objects.new('rough_tufts', me); scene.collection.objects.link(o)
    print('TUFTS', n, 'tris', len(Ff))
    return o
scatter_tufts()

# ───────── trees, bushes, rocks from the kit (linked duplicates) ─────────
proto = {k: fn() for k, fn in [('round', C.tree_round), ('pine', C.tree_pine), ('autumn', C.tree_autumn), ('bush', C.bush_round),
                                ('bushf', C.bush_flower), ('boulder', C.rock_boulder), ('slab', C.rock_slab), ('cluster', C.rock_cluster),
                                ('reed', C.reed_clump), ('lily', C.lily_pad)]}
for o in proto.values(): o.hide_render = True; o.location = (0, 0, -500)
def place(kind, x, z, s=1.0, yaw=None, sink=0.0):
    o = proto[kind].copy(); scene.collection.objects.link(o); o.hide_render = False
    o.location = gpos(x, z, -sink); o.rotation_euler = (0, 0, rng.uniform(0, 6.28) if yaw is None else yaw); o.scale = (s, s, s)
    return o

def clear_of_play(x, z, margin):
    """Distance check against the fairway/green/sand/tee and the main sight lines."""
    if -3 - margin < x < 50 + margin and abs(z) < 6.0 + margin: return False
    if ell(x, z, (41, 0, 6.5 + 2.2 + margin, 5.5 + 2.2 + margin)) < 1: return False
    if ell(x, z, (33.5, -6, 3.2 + margin, 2.0 + margin)) < 1: return False
    return True

trees = []
for _ in range(9000):
    x = rng.uniform(-38, 90); z = rng.uniform(-43, 43)
    d = out_dist(x, z)
    if d == 0:   # inside the hole: only on the berm and well off the line of play
        if not (abs(z) > 10.5 or x > 50.5 or x < -6): continue
        if not clear_of_play(x, z, 3.5): continue
        if rng.random() > 0.35: continue
    else:
        if rng.random() > 0.55 + 0.3 * min(1, d / 15): continue
    if ISLAND and ell(x, z) < 1.85: continue
    if x < -4 and abs(z) < 4: continue                     # tee camera spot
    if any((x - tx) ** 2 + (z - tz) ** 2 < (3.6 if d > 0 else 4.0) ** 2 for tx, tz in trees[-400:]): continue
    trees.append((x, z))
    if len(trees) > 520: break
for (x, z) in trees:
    r = rng.random()
    kind = 'round' if r < 0.5 else 'pine' if r < 0.78 else 'autumn'
    place(kind, x, z, rng.uniform(0.85, 1.35), sink=0.1)
print('TREES', len(trees))

# bushes: along the edges of the rough, in front of the tree line
bushes = 0
for _ in range(4000):
    x = rng.uniform(-30, 80); z = rng.uniform(-30, 30)
    if not clear_of_play(x, z, 1.8): continue
    if ISLAND and ell(x, z) < 1.82: continue
    if x < -3 and abs(z) < 4: continue
    if out_dist(x, z) == 0 and abs(z) < 8.5 and x < 49: continue
    if any((x - tx) ** 2 + (z - tz) ** 2 < 2.2 ** 2 for tx, tz in trees[:]): continue
    if rng.random() > 0.25: continue
    place('bushf' if rng.random() < 0.3 else 'bush', x, z, rng.uniform(0.7, 1.2), sink=0.05); bushes += 1
    if bushes > 140: break
# rocks: a few mossy rocks in the rough and by the green bank
rocks_at = [(48.5, -6.5, 'boulder', 0.8), (50.2, 4.5, 'cluster', 0.9), (24, 8.6, 'slab', 0.8), (12, -9.2, 'boulder', 0.7),
            (30.5, 9.5, 'cluster', 0.7), (-5.5, 6.5, 'slab', 0.7), (6, 10.5, 'boulder', 0.9), (36.5, -10.5, 'slab', 0.9)]
for _ in range(50):
    x = rng.uniform(-30, 80); z = rng.uniform(-30, 30)
    if clear_of_play(x, z, 2.0) and not (ISLAND and ell(x, z) < 1.85): rocks_at.append((x, z, rng.choice(['boulder', 'slab', 'cluster']), rng.uniform(0.6, 1.3)))
for (x, z, k, s) in rocks_at:
    if ISLAND and 0.9 < ell(x, z) < 1.85: continue
    place(k, x, z, s, sink=0.08)

# ───────── island concept extras: water, reeds, lily pads, rocks on the cliff, a footbridge ─────────
if ISLAND:
    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=1, fill_type='NGON', location=(G_ELL[0], -G_ELL[1], WATER_Y))
    w = bpy.context.object; w.scale = (G_ELL[2] * 1.82, G_ELL[3] * 1.82, 1)
    wm = bpy.data.materials.new('water'); wm.use_nodes = True
    b = wm.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*C.lin(C.PAL['water']), 1)
    b.inputs['Roughness'].default_value = 0.06; b.inputs['Alpha'].default_value = 0.82
    try: b.inputs['Specular IOR Level'].default_value = 0.5
    except Exception: pass
    try: wm.surface_render_method = 'DITHERED'
    except Exception: wm.blend_method = 'BLEND'
    w.data.materials.append(wm)
    # rocks around the island cliff
    for k in range(26):
        a = k / 26 * 2 * math.pi + rng.uniform(-0.08, 0.08)
        rr = rng.uniform(1.02, 1.1)
        x = G_ELL[0] + math.cos(a) * G_ELL[2] * rr; z = G_ELL[1] + math.sin(a) * G_ELL[3] * rr
        if abs(math.sin(a)) < 0.35 and math.cos(a) < 0 and abs(z - 3.0) < 1.6: continue   # leave room for the bridge
        o = place(rng.choice(['boulder', 'slab', 'cluster']), x, z, rng.uniform(0.7, 1.25), sink=0.1)
        o.location.z = max(o.location.z, WATER_Y - 0.25)
    # reeds on the shores, lily pads on the water
    for k in range(60):
        a = rng.uniform(0, 2 * math.pi)
        for _ in range(20):
            rr = rng.uniform(1.4, 1.75)
            x = G_ELL[0] + math.cos(a) * G_ELL[2] * rr; z = G_ELL[1] + math.sin(a) * G_ELL[3] * rr
            h = float(world_h(x, z))
            if WATER_Y - 0.15 < h < WATER_Y + 0.25: break
        else: continue
        if math.cos(a) < -0.6 and abs(z - 3.0) < 2.0: continue
        o = place('reed', x, z, rng.uniform(0.8, 1.3)); o.location.z = max(o.location.z, WATER_Y - 0.1)
    for k in range(34):
        a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(1.17, 1.42)
        x = G_ELL[0] + math.cos(a) * G_ELL[2] * rr; z = G_ELL[1] + math.sin(a) * G_ELL[3] * rr
        o = place('lily', x, z, rng.uniform(0.9, 1.6)); o.location.z = WATER_Y + 0.005
    # wooden footbridge from the fairway to the island (visual: golfers walk over, balls must carry)
    bz = 3.0; bx0, bx1 = 25.6, 33.4
    h0, h1 = float(world_h(bx0, bz)), float(world_h(bx1, bz))
    deck = max(h0, h1) + 0.05
    n = 22
    for k in range(n):
        t = (k + 0.5) / n; x = bx0 + (bx1 - bx0) * t
        arch = 0.35 * math.sin(math.pi * t)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -bz, deck + arch))
        o = bpy.context.object; o.scale = ((bx1 - bx0) / n * 0.86, 1.6, 0.08)
        o.rotation_euler = (0, -math.atan(0.35 * math.pi * math.cos(math.pi * t) / (bx1 - bx0)), rng.uniform(-0.02, 0.02))
        o.data.materials.append(C.mat('wood' if k % 3 else 'wood_dk'))
    for x in np.linspace(bx0 + 0.2, bx1 - 0.2, 5):
        t = (x - bx0) / (bx1 - bx0); arch = 0.35 * math.sin(math.pi * t)
        for side in (-0.75, 0.75):
            bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -bz + side, deck + arch - 0.2 + 0.45))
            o = bpy.context.object; o.scale = (0.1, 0.1, 1.3); o.data.materials.append(C.mat('wood_dk'))
    for side in (-0.75, 0.75):
        pts = []
        for k in range(12):
            t = k / 11; x = bx0 + 0.2 + (bx1 - bx0 - 0.4) * t
            pts.append(Vector((x, -bz + side, deck + 0.35 * math.sin(math.pi * (x - bx0) / (bx1 - bx0)) + 0.95)))
        cd = bpy.data.curves.new('rail', 'CURVE'); cd.dimensions = '3D'; cd.bevel_depth = 0.045; cd.bevel_resolution = 1
        sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts): p.co = (*q, 1)
        o = bpy.data.objects.new('rail', cd); scene.collection.objects.link(o); cd.materials.append(C.mat('wood'))

# ───────── light, sky, mist ─────────
sun, sd = C.add_sun(elev_deg=27, azim_deg=-40, energy=4.6)
C.setup_world(sd, strength=0.9)
scene.use_nodes = True
vl = bpy.context.view_layer; vl.use_pass_mist = True
scene.world.mist_settings.start = 25; scene.world.mist_settings.depth = 140; scene.world.mist_settings.falloff = 'QUADRATIC'
nt = scene.node_tree
for nd in list(nt.nodes): nt.nodes.remove(nd)
rl = nt.nodes.new('CompositorNodeRLayers'); comp = nt.nodes.new('CompositorNodeComposite')
mx = nt.nodes.new('CompositorNodeMixRGB'); mx.blend_type = 'MIX'; mx.inputs[2].default_value = (*C.lin('#F3D6B4'), 1)
mm = nt.nodes.new('CompositorNodeMath'); mm.operation = 'MULTIPLY'; mm.inputs[1].default_value = 0.38
nt.links.new(rl.outputs['Mist'], mm.inputs[0]); nt.links.new(mm.outputs['Value'], mx.inputs[0])
nt.links.new(rl.outputs['Image'], mx.inputs[1]); nt.links.new(mx.outputs['Image'], comp.inputs['Image'])

# ───────── cameras ─────────
bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam; cam.data.clip_end = 600; cam.data.clip_start = 0.05
cp = cupP
VIEWDEF = {
    'tee':      dict(loc=gpos(-4.2, 0.4, 2.3), at=gpos(38, 0.0, -3.4), lens=24),
    'overview': dict(loc=gpos(-4, 24, 24), at=gpos(26, -2, -5), lens=26),
    'green':    dict(loc=Vector((cp.x - 2.0, cp.y - 1.05, cp.z + 1.05)), at=Vector((cp.x + 0.1, cp.y + 0.1, cp.z + 0.12)), lens=30),
    'island_overview': dict(loc=gpos(8, 27, 23), at=gpos(40, -1, -2), lens=28),
    'island_approach': dict(loc=gpos(17, -3.0, 3.3), at=gpos(41, 1.0, -0.6), lens=30),
}
for vname in VIEWS:
    vd = VIEWDEF[vname]
    cam.location = vd['loc']; C.look_at(cam, vd['at']); cam.data.lens = vd['lens']
    # keep big props out of the lens: hide anything near the camera / its sight line (overviews)
    for o in scene.objects:
        if o.type != 'MESH' or o.name.split('.')[0] not in [p.name for p in proto.values()] or o.location.z < -100: continue
        rel = o.location - cam.location
        hide = 'overview' in vname and rel.length < 34 and rel.normalized().dot((vd['at'] - cam.location).normalized()) > 0.8
        o.hide_render = hide
    if vname == 'green':
        cam.data.dof.use_dof = True; cam.data.dof.focus_distance = (vd['at'] - vd['loc']).length; cam.data.dof.aperture_fstop = 2.8
    else:
        cam.data.dof.use_dof = False
    out = os.path.join(OUT_DIR, f'hole1-{vname}.png')
    C.setup_render(out, samples=SAMPLES)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', out)

for code, sg, thr in (('G', 0.6, 0.5), ('F', 1.0, 0.5), ('S', 0.8, 0.48)):
    mx_cm, pct = deviation_cm(code, sg, thr)
    print(f'EDGE {code}: max drawn-vs-grid offset {mx_cm:.1f} cm, area differing {pct:.3f}% of textured region')
