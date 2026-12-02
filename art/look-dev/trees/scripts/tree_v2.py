# Tree v2 ("leafy blob" broadleaf), built entirely from this script, no add-ons. Blender 4.4.
#   trunk  : tapered, gently bent 8-sided cylinder with a root flare and a few stubby branches into the crown
#   blobs  : 3-6 lumpy metaballs merged into one smooth canopy mass (fills gaps, mostly hidden under leaves)
#   leaf   : one small curved leaf with a rounded tip (6 verts, 4 tris)
#   scatter: a Geometry Nodes tree scatters the leaf over the blob surface (Poisson disk), aligned to the surface
#            normal, random spin / tilt / size, a little fewer and flatter on top; instances realized
#   normals: a Data Transfer modifier copies custom normals from the blob (nearest face interpolated) onto the
#            leaves, so the crown lights like one soft shape; individual leaves read at the edges and underside
#   colour : one vertex-colour material ('Col' -> glTF COLOR_0) for the whole tree = one draw call per tree kind
#
#   build(variant, seed) -> one mesh object, origin at the base, metres, +Z up (export turns it +Y up)
#   variants: 'round' (green broadleaf, replaces kit tree_round), 'autumn' (gold/rust crown on a birch trunk,
#             replaces kit tree_autumn), 'round_b' (another seed of the green one, for look-dev)
#
# Run (export + renders):  Blender -b -P tree_v2.py -- [export] [closeup] [compare] [samples=16]
import bpy, bmesh, os, sys, math, random, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.normpath(os.path.join(HERE, '..', '..', 'scripts')))   # look-dev/scripts: common.py
import common as C

TREES = os.path.normpath(os.path.join(HERE, '..'))
GAME = os.path.normpath(os.path.join(TREES, '..', '..', '..'))
EXPORTS = os.path.join(TREES, 'exports'); RENDERS = os.path.join(TREES, 'renders')

# ───────── variant parameters ─────────
VARIANTS = {
    # grad: crown colour by height, bottom (darker, cooler) -> middle -> top (lighter, warmer). Greens sit a little
    # bluer than the grass (rough #3F7D2C) so trees separate from it.
    # clumps: (angle offset deg or None for the top one, distance from the axis, centre height below the tree top,
    #          radius xy, radius z); the crown is 3-5 separate puffs with creases between them
    'round':  dict(seed=4, height=5.8, crown_w=1.15, trunk='bark', fork=0.36, grad=('#336B58', '#4A9258', '#B2CC55'),
                   clumps=[(None, 0.15, 1.2, 1.15, 0.95), (0, 1.25, 2.55, 1.05, 0.85), (125, 1.2, 2.35, 1.0, 0.82),
                           (235, 1.15, 2.7, 0.95, 0.8)]),
    'round_b': dict(seed=21, height=6.0, crown_w=1.2, trunk='bark', fork=0.36, grad=('#336B58', '#4A9258', '#B2CC55'),
                   clumps=[(None, 0.2, 1.15, 1.1, 0.92), (20, 1.3, 2.5, 1.0, 0.82), (110, 1.2, 2.25, 0.9, 0.78),
                           (200, 1.3, 2.65, 1.05, 0.85), (290, 1.1, 2.0, 0.85, 0.72)]),
    'autumn': dict(seed=7, height=6.2, crown_w=1.0, trunk='birch', fork=0.37, grad=('#A0583A', '#DA8234', '#F6D062'),
                   clumps=[(None, 0.1, 1.05, 0.95, 0.85), (0, 0.95, 2.25, 0.9, 0.78), (130, 0.9, 2.05, 0.85, 0.75),
                           (245, 0.95, 2.9, 0.8, 0.7)]),
}

# ───────── seeded variants (round 7): 5 per type, shape varies with the seed ─────────
TYPES = {
    # h: tree height range; cw / ch: crown width / height factor ranges; n: puff counts to pick from; size: puff
    # size; fork: fork height (fraction of the height); lean: max trunk lean at the fork (m)
    'round':  dict(trunk='bark', grad=('#336B58', '#4A9258', '#B2CC55'), h=(5.3, 6.4), cw=(0.85, 1.25), ch=(0.9, 1.15),
                   n=(3, 4, 4, 5), size=1.0, styles=('dome', 'spread', 'tall', 'lopsided', 'dome'), fork=(0.3, 0.42), lean=0.4),
    'autumn': dict(trunk='bark', grad=('#A0583A', '#DA8234', '#F6D062'), under='#B85E3C', under_k=0.8, crease_k=0.25, h=(5.0, 6.2), cw=(0.85, 1.25), ch=(0.9, 1.15),
                   n=(3, 4, 4, 5), size=0.95, styles=('spread', 'tall', 'dome', 'lopsided', 'spread'), fork=(0.3, 0.42), lean=0.4),
    'birch':  dict(trunk='birch', grad=('#3E7E52', '#6EAE55', '#CDE27C'), h=(6.0, 7.0), cw=(0.72, 0.98), ch=(1.0, 1.25),
                   n=(3, 4, 4), size=0.85, fork=(0.34, 0.46), lean=0.55, styles=('dome', 'tall', 'lopsided', 'tall', 'dome')),
}
SEEDS = {'round': (4, 112, 131, 147, 158), 'autumn': (203, 214, 226, 237, 249), 'birch': (305, 316, 327, 338, 349)}

def tree_params(kind, seed):
    """Parameters for one variant. round seed 4 is the round-5 tree, kept as variant 0."""
    if kind == 'round' and seed == 4: return dict(VARIANTS['round'])
    T = TYPES[kind]; rng = random.Random(seed * 7 + 3)
    H = rng.uniform(*T['h']); cw = rng.uniform(*T['cw']); ch = rng.uniform(*T['ch'])
    n = rng.choice(T['n'])
    # crown style: dome (puffs round a top puff), spread (wide and flat), tall (puffs stacked up the crown),
    # lopsided (puffs to one side)
    style = T.get('styles', ('dome', 'spread', 'tall', 'lopsided'))[seed % len(T.get('styles', 'abcd'))]
    if style == 'spread': cw *= 1.2; ch *= 0.85
    if style == 'tall': cw *= 0.82; H += 0.4
    sw = T['size'] * (0.85 + 0.15 * cw)
    top_d = rng.uniform(0.0, 0.3) + (0.45 if style == 'lopsided' else 0)
    clumps = [(None if style != 'lopsided' else 0, top_d, (1.35 if style == 'spread' else 1.15) * ch,
               rng.uniform(1.0, 1.2) * sw, rng.uniform(0.85, 0.95) * sw * (0.85 if style == 'spread' else 1))]
    for j in range(n - 1):
        rxy = rng.uniform(0.85, 1.1) * sw
        below = rng.uniform(2.0, 2.8) * ch
        d = rng.uniform(0.95, 1.3) * cw * T['size']
        ang = j * 360 / (n - 1) + rng.uniform(-25, 25)
        flat = rng.uniform(0.78, 0.9)
        if style == 'spread': d *= 1.12; below = rng.uniform(2.0, 2.4) * ch; flat *= 0.85
        if style == 'tall': below = min(1.75 + 0.75 * j, 3.1) * ch; d *= 0.8; ang = j * 137.5 + rng.uniform(-15, 15)
        if style == 'lopsided': ang = -100 + j * 200 / max(1, n - 2) + rng.uniform(-15, 15)
        if style == 'dome' and n >= 4 and j == n - 2 and rng.random() < 0.6:   # a smaller puff higher up the side
            rxy *= 0.8; below = rng.uniform(1.6, 1.9) * ch
        clumps.append((ang, d, below, rxy, rxy * flat))
    low = max(b + rz * 1.12 for _, _, b, _, rz in clumps[1:])  # bottom of the lowest puff, below the top
    fork = min(rng.uniform(*T['fork']), (H - low - 0.35) / H)
    extra = {k: T[k] for k in ('under', 'under_k', 'crease_k') if k in T}
    return dict(**extra, seed=seed, style=style, height=H, crown_w=cw, trunk=T['trunk'], fork=max(0.22, fork), grad=T['grad'],
                clumps=clumps, lean=rng.uniform(0.05, T['lean']), curve=rng.uniform(-0.2, 0.2), uv_seed=seed)

def grad3(stops, h):
    """Colour on a 3-stop gradient (linear colours), h in 0..1, middle stop at 0.5."""
    a, b, c = (lin(x) for x in stops)
    h = min(1.0, max(0.0, h))
    return mix(a, b, h / 0.5) if h < 0.5 else mix(b, c, (h - 0.5) / 0.5)

def lin(h): return C.lin(h)

def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))

# ───────── trunk ─────────
def _tube(bm, path, radii, sides, rng, cap_top=True, ridge=0.0, twist=0.0, nz=0.0):
    """Rings along a polyline (frame carried along the path so the tube never twists), smooth tube.
    Bark: with ridge > 0 every other vertex round the ring is pushed out (ridge) / in (furrow), the furrows spiral
    a little up the trunk (twist, radians per ring) and nz adds low-frequency lumps. The 'groove' vertex layer
    (1 = in a furrow) drives the bark colour later."""
    from mathutils import noise
    gl = bm.verts.layers.float.get('groove') or bm.verts.layers.float.new('groove')
    off = Vector((rng.uniform(0, 40), rng.uniform(0, 40), rng.uniform(0, 40)))
    rings = []
    t0 = (path[1] - path[0]).normalized()
    ref = Vector((1, 0, 0)) if abs(t0.x) < 0.9 else Vector((0, 1, 0))
    u = (ref - t0 * ref.dot(t0)).normalized()
    for i, (p, r) in enumerate(zip(path, radii)):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = (u - t * u.dot(t)).normalized(); w = t.cross(u)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + twist * i
            # bark plates: two ridge vertices then one furrow vertex round the ring (ring size a multiple of 3)
            g = (0.0 if (k + i // 3) % 3 == 2 else rng.uniform(0.85, 1.0)) if ridge else 0.5   # 1 ridge, 0 furrow
            d = (u * math.cos(a) + w * math.sin(a))
            rr = r * (1 + rng.uniform(-0.03, 0.03) + ridge * (g - 0.7) * 1.6 + nz * noise.noise(p * 1.7 + d * 0.6 + off))
            v = bm.verts.new(p + d * rr); v[gl] = 1.0 - g
            ring.append(v)
        rings.append(ring)
    faces = []
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            faces.append(bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k])))
    if cap_top:
        faces.append(bm.faces.new(rings[-1]))
    return faces

def trunk(P, rng, targets=None):
    """Thick, slightly bent trunk with a strong root flare that splits into 2-3 limbs running up into the crown."""
    bm = bmesh.new()
    birch = P['trunk'] == 'birch'
    Hs = P['height'] * P.get('fork', 0.5 if birch else 0.4)   # where the trunk forks
    lean = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized()
    if 'lean_vec' in P: lean = P['lean_vec'].normalized() if P['lean_vec'].length > 1e-6 else lean
    side = Vector((-lean.y, lean.x, 0))
    path, radii = [], []
    n = 10 if birch else 6
    r0, r1 = (0.24, 0.15) if birch else (0.36, 0.25)
    for i in range(n + 1):
        t = i / n
        if 'lean_vec' in P:   # seeded variants: lean grows up the trunk, plus a sideways curve
            bend = P['lean_vec'] * t ** 1.4 + side * (P['curve'] * math.sin(t * math.pi)) + lean * 0.03 * math.sin(t * 7 + 1)
        else:
            bend = lean * (0.14 * math.sin(t * math.pi * 0.9) + 0.04 * math.sin(t * 7 + 1))
        path.append(Vector((bend.x, bend.y, -0.05 + t * Hs)))
        flare = (0.14 if birch else 0.3) * max(0, 1 - t * 4) ** 2
        radii.append(r0 * (1 - t) + r1 * t + flare)
    _tube(bm, path, radii, 12 if birch else 15, rng, ridge=0.03 if birch else 0.12, twist=0.05, nz=0.07)
    tips = []
    top = path[-1]
    nl = len(targets) if targets else rng.choice((2, 3, 3))
    a0 = rng.uniform(0, 6.3)
    zc = P['height'] - 2.25                              # crown centre height (see blobs)
    for j in range(nl):
        ang = a0 + 2 * math.pi * j / nl + rng.uniform(-0.35, 0.35)
        out = rng.uniform(0.55, 0.95) * P['crown_w']
        tip = Vector((math.cos(ang) * out, math.sin(ang) * out, zc + rng.uniform(-0.1, 0.5)))
        if targets:
            tip = targets[j].copy(); ang = math.atan2(tip.y - top.y, tip.x - top.x)
        start = top - Vector((0, 0, 0.25)) + Vector((math.cos(ang), math.sin(ang), 0)) * r1 * 0.3
        mid = start.lerp(tip, 0.5) + Vector((0, 0, 0.25))
        bp = [start, start.lerp(mid, 0.6), mid, mid.lerp(tip, 0.6), tip]
        rr = r1 * (0.78 if nl == 2 else 0.68 if nl == 3 else 0.6)
        br = [rr, rr * 0.88, rr * 0.7, rr * 0.5, rr * 0.3]
        _tube(bm, bp, br, 9, rng, ridge=0.03 if birch else 0.1, twist=0.04, nz=0.05)
        tips.append(tip)
    me = bpy.data.meshes.new('trunk'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('trunk', me); bpy.context.scene.collection.objects.link(ob)
    return ob, top, tips

# ───────── blob canopy (metaballs -> one smooth lumpy mass) ─────────
def blobs(P, rng, top, tips):
    mb = bpy.data.metaballs.new('crown'); mb.resolution = 0.2; mb.render_resolution = 0.2; mb.threshold = 0.6
    cx, cy = top.x * 0.4, top.y * 0.4
    W = P['crown_w']
    zc = P['height'] - 2.25
    balls = [((cx, cy, zc), 1.35 * W)]
    nb = rng.randint(4, 5)
    for j in range(nb):
        a = 2 * math.pi * j / nb + rng.uniform(-0.25, 0.25)
        rr = rng.uniform(0.9, 1.15) * W
        d = rng.uniform(1.05, 1.3) * W
        z = zc + rng.uniform(-0.3, 0.4)
        balls.append(((cx + math.cos(a) * d, cy + math.sin(a) * d, z), rr))
    balls.append(((cx + rng.uniform(-0.3, 0.3), cy + rng.uniform(-0.3, 0.3), zc + 1.2), 1.05 * W))   # crown top
    for (x, y, z), r in balls:
        e = mb.elements.new(); e.co = (x, y, z); e.radius = r * 1.32; e.stiffness = 1.4
        e.type = 'ELLIPSOID'; e.size_x = e.size_y = 1.0; e.size_z = 0.85
    mo = bpy.data.objects.new('crown_mb', mb); bpy.context.scene.collection.objects.link(mo)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(mo.evaluated_get(dg))
    bpy.data.objects.remove(mo, do_unlink=True); bpy.data.metaballs.remove(mb)
    ob = bpy.data.objects.new('blob', me); bpy.context.scene.collection.objects.link(ob)
    # lumps: low-frequency noise pushed along the normal, then a gentle smooth, then decimate to a game budget
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    seed_off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
    from mathutils import noise
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.18 * noise.noise(v.co * 0.9 + seed_off)
    bm.to_mesh(me); bm.free()
    def mod_apply(kind, **kw):
        m = ob.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(m, k, v)
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_apply(modifier=m.name)
    mod_apply('SMOOTH', factor=0.8, iterations=6)
    mod_apply('DECIMATE', decimate_type='COLLAPSE', ratio=min(1.0, 520 / max(1, len(me.polygons))))
    for p in me.polygons: p.use_smooth = True
    return ob

# ───────── clumped crown: a few separate lumpy puffs ─────────
def clump_layout(P, rng):
    """[(centre, radii)] for the crown's puffs, from P['clumps']."""
    H = P['height']; a0 = rng.uniform(0, 360); out = []
    for ang, d, below, rxy, rz in P['clumps']:
        a = math.radians((rng.uniform(0, 360) if ang is None else a0 + ang) + rng.uniform(-12, 12))
        k = rng.uniform(0.95, 1.05)
        c = Vector((math.cos(a) * d, math.sin(a) * d, H - below + rng.uniform(-0.1, 0.1)))
        k *= P.get('clump_k', 1.12)
        out.append((c, Vector((rxy * k, rxy * k * rng.uniform(0.9, 1.0), rz * k))))
    return out

def clump_d(p, c, r):
    """normalised ellipsoid distance (1 = on the clump's surface)."""
    q = p - c
    return math.sqrt((q.x / r.x) ** 2 + (q.y / r.y) ** 2 + (q.z / r.z) ** 2)

def clump_n(p, c, r):
    q = p - c
    e = Vector((q.x / r.x ** 2, q.y / r.y ** 2, q.z / r.z ** 2))
    return e.normalized() if e.length > 1e-6 else Vector((0, 0, 1))

def owner(p, cl):
    ds = sorted((clump_d(p, c, r), i) for i, (c, r) in enumerate(cl))
    return ds[0][1], ds[0][0], (ds[1][0] if len(ds) > 1 else 9.0)

def clump_blob(cl, rng, subdiv=3, cut=True):
    """One low-poly lumpy ellipsoid per clump (they intersect, leaving creases); faces buried inside another clump
    are dropped."""
    from mathutils import noise
    bm = bmesh.new()
    for i, (c, r) in enumerate(cl):
        tmp = bmesh.new(); bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
        off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
        for v in tmp.verts:
            n = v.co.normalized()
            k = 0.93 + 0.1 * noise.noise(n * 1.6 + off)
            v.co = c + Vector((n.x * r.x, n.y * r.y, n.z * r.z)) * k
        n0 = len(bm.faces)
        me = bpy.data.meshes.new('t'); tmp.to_mesh(me); tmp.free(); bm.from_mesh(me); bpy.data.meshes.remove(me)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n0:]: f.material_index = i
    bm.faces.ensure_lookup_table()
    dead = [] if not cut else [f for f in bm.faces if any(j != f.material_index and clump_d(f.calc_center_median(), c, r) < 0.97 for j, (c, r) in enumerate(cl))]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    me = bpy.data.meshes.new('blob'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('blob', me); bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = 0.45
    with bpy.context.temp_override(object=ob, active_object=ob): bpy.ops.object.modifier_apply(modifier='d')
    for p in me.polygons: p.use_smooth = True
    return ob

def trim_leaves(lv, cl, max_out=0.24, buried=0.95):
    """Drop leaves buried inside another clump and stray leaves sticking far out of their clump (8 verts a leaf)."""
    me = lv.data; nv = 8; bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    kill = []
    for li in range(len(bm.verts) // nv):
        vs = bm.verts[li * nv:(li + 1) * nv]
        cen = sum((v.co for v in vs), Vector()) / nv
        i, d1, d2 = owner(cen, cl)
        c, r = cl[i]
        far = max((clump_d(v.co, c, r) - 1) * (r.x + r.y + r.z) / 3 for v in vs)   # metres outside the puff
        if d2 < buried or far > max_out: kill.extend(vs)
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(me); bm.free()
    return len(me.vertices) // nv

def clump_shading(ob, P, cl, z0, z1, part):
    """Colour + normals for blob/leaves: the normal is the owning clump's ellipsoid normal (every card on a puff
    lights like the puff: bright side, shadow side); colour = crown gradient by height, darkened on the clump's
    underside and in the creases where two clumps meet."""
    me = ob.data
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    rnd = me.attributes['leaf_rand'].data if part == 'leaves' else None
    norms = []; cache = {}
    for li, lp in enumerate(me.loops):
        vi = lp.vertex_index
        if vi not in cache:
            v = me.vertices[vi].co
            key = (sum((me.vertices[j].co for j in range((vi // 8) * 8, (vi // 8) * 8 + 8)), Vector()) / 8) if part == 'leaves' else v
            i, d1, d2 = owner(key, cl)
            n = clump_n(v, *cl[i])
            c = grad3(P['grad'], (v.z - z0) / max(1e-3, z1 - z0))
            under = max(0.0, min(1.0, (0.25 - n.z) / 1.0))            # 0 on the upper half .. 1 straight down
            # underside: toward a darker shade of the bottom colour, or (autumn, round 9) a warm reddish brown that
            # stays light enough to read as autumn leaves in shadow, not burnt
            uc = lin(P['under']) if 'under' in P else tuple(x * 0.32 for x in lin(P['grad'][0]))
            c = mix(c, uc, under ** 1.2 * P.get('under_k', 0.85))
            crease = max(0.0, min(1.0, 1 - (d2 - 1.0) / 0.3))          # 1 where another clump is right there
            k = (1 - P.get('crease_k', 0.5) * crease) * (0.97 + 0.06 * rnd[vi].value if rnd else 0.85)
            cache[vi] = (tuple(x * k for x in c), tuple(n))
        c, n = cache[vi]
        vals[li * 4:li * 4 + 4] = (*c, 1); norms.append(n)
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr
    return norms

# ───────── one leaf ─────────
def leaf_mesh(L=0.78, W=0.52):
    """Small leaf in the XY plane, base at the origin, tip along +Y, face normal +Z; cupped along its length and
    folded a little at the midrib, rounded tip (two shoulders + tip)."""
    def z(x, y): return 0.18 * (y / L) ** 2 * L - 0.12 * abs(x)       # curls up toward the tip, folded at the rib
    pts = [(0, -0.02), (-W * 0.40, L * 0.22), (W * 0.40, L * 0.22), (-W * 0.50, L * 0.55), (W * 0.50, L * 0.55),
           (-W * 0.30, L * 0.86), (W * 0.30, L * 0.86), (0, L)]
    vs = [Vector((x, y, z(x, y))) for x, y in pts]
    faces = [(0, 2, 1), (1, 2, 4, 3), (3, 4, 6, 5), (5, 6, 7)]
    me = bpy.data.meshes.new('leaf'); me.from_pydata(vs, [], faces); me.update()
    ob = bpy.data.objects.new('leaf', me); bpy.context.scene.collection.objects.link(ob)
    return ob

# ───────── Geometry Nodes scatter ─────────
def scatter_group(blob, leaf, seed, spacing=0.21, density=110.0):
    ng = bpy.data.node_groups.new('tree_v2_leaf_scatter', 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N, Lk = ng.nodes, ng.links.new
    def node(t, **inp):
        n = N.new(t)
        for k, v in inp.items(): n.inputs[k].default_value = v
        return n
    def rand_float(lo, hi, s):
        r = node('FunctionNodeRandomValue'); r.data_type = 'FLOAT'
        r.inputs['Min'].default_value = lo; r.inputs['Max'].default_value = hi; r.inputs['Seed'].default_value = s
        return r.outputs['Value']
    out = N.new('NodeGroupOutput')
    bo = N.new('GeometryNodeObjectInfo'); bo.inputs['Object'].default_value = blob; bo.transform_space = 'RELATIVE'
    lo = N.new('GeometryNodeObjectInfo'); lo.inputs['Object'].default_value = leaf; lo.transform_space = 'ORIGINAL'
    # fewer leaves on top: keep a point with probability 1 - 0.3 * max(0, normal.z)^2
    nrm = N.new('GeometryNodeInputNormal')
    sep = N.new('ShaderNodeSeparateXYZ'); Lk(nrm.outputs['Normal'], sep.inputs['Vector'])
    dist = node('GeometryNodeDistributePointsOnFaces'); dist.distribute_method = 'POISSON'
    dist.inputs['Distance Min'].default_value = spacing; dist.inputs['Density Max'].default_value = density
    dist.inputs['Seed'].default_value = seed
    Lk(bo.outputs['Geometry'], dist.inputs['Mesh'])
    # density factor in the face domain
    up = node('ShaderNodeMath'); up.operation = 'MAXIMUM'; up.inputs[1].default_value = 0.0; Lk(sep.outputs['Z'], up.inputs[0])
    up2 = node('ShaderNodeMath'); up2.operation = 'POWER'; up2.inputs[1].default_value = 2.0; Lk(up.outputs[0], up2.inputs[0])
    keep = node('ShaderNodeMath'); keep.operation = 'MULTIPLY_ADD'; keep.inputs[1].default_value = -0.3; keep.inputs[2].default_value = 1.0
    Lk(up2.outputs[0], keep.inputs[0])
    Lk(keep.outputs[0], dist.inputs['Density Factor'])
    # rotation: align leaf +Z to the surface normal, random spin round it, then tilt the tip out from the surface
    # (less tilt on top: flatter leaves there, more at the sides/underside so they read at the silhouette)
    align = N.new('FunctionNodeAlignRotationToVector'); align.axis = 'Z'
    Lk(dist.outputs['Normal'], align.inputs['Vector'])
    spin = N.new('FunctionNodeAxisAngleToRotation'); spin.inputs['Axis'].default_value = (0, 0, 1)
    Lk(rand_float(0, 2 * math.pi, seed + 1), spin.inputs['Angle'])
    r1 = N.new('FunctionNodeRotateRotation'); r1.rotation_space = 'LOCAL'
    Lk(align.outputs['Rotation'], r1.inputs['Rotation']); Lk(spin.outputs['Rotation'], r1.inputs['Rotate By'])
    # tilt angle (negative X rotation lifts the +Y tip toward +Z = outward): rand(0.25..0.85) * (1 - 0.55 * up)
    sepn = N.new('ShaderNodeSeparateXYZ'); Lk(dist.outputs['Normal'], sepn.inputs['Vector'])
    upn = node('ShaderNodeMath'); upn.operation = 'MAXIMUM'; upn.inputs[1].default_value = 0.0; Lk(sepn.outputs['Z'], upn.inputs[0])
    flat = node('ShaderNodeMath'); flat.operation = 'MULTIPLY_ADD'; flat.inputs[1].default_value = -0.55; flat.inputs[2].default_value = 1.0
    Lk(upn.outputs[0], flat.inputs[0])
    tilt = node('ShaderNodeMath'); tilt.operation = 'MULTIPLY'
    Lk(rand_float(-0.32, -0.05, seed + 2), tilt.inputs[0]); Lk(flat.outputs[0], tilt.inputs[1])
    tax = N.new('FunctionNodeAxisAngleToRotation'); tax.inputs['Axis'].default_value = (1, 0, 0)
    Lk(tilt.outputs[0], tax.inputs['Angle'])
    r2 = N.new('FunctionNodeRotateRotation'); r2.rotation_space = 'LOCAL'
    Lk(r1.outputs['Rotation'], r2.inputs['Rotation']); Lk(tax.outputs['Rotation'], r2.inputs['Rotate By'])
    # sit slightly off the surface (random), so leaves layer instead of z-fighting the blob
    off = N.new('ShaderNodeVectorMath'); off.operation = 'SCALE'
    Lk(dist.outputs['Normal'], off.inputs[0]); Lk(rand_float(-0.03, 0.04, seed + 3), off.inputs['Scale'])
    setp = N.new('GeometryNodeSetPosition'); Lk(dist.outputs['Points'], setp.inputs['Geometry']); Lk(off.outputs[0], setp.inputs['Offset'])
    inst = N.new('GeometryNodeInstanceOnPoints')
    Lk(setp.outputs['Geometry'], inst.inputs['Points']); Lk(lo.outputs['Geometry'], inst.inputs['Instance'])
    Lk(r2.outputs['Rotation'], inst.inputs['Rotation'])
    Lk(rand_float(0.85, 1.15, seed + 4), inst.inputs['Scale'])
    # per-leaf random number for colouring later (instance domain -> point domain after realize)
    st = N.new('GeometryNodeStoreNamedAttribute'); st.data_type = 'FLOAT'; st.domain = 'INSTANCE'
    st.inputs['Name'].default_value = 'leaf_rand'
    Lk(inst.outputs['Instances'], st.inputs['Geometry']); Lk(rand_float(0, 1, seed + 5), st.inputs['Value'])
    real = N.new('GeometryNodeRealizeInstances'); Lk(st.outputs['Geometry'], real.inputs['Geometry'])
    Lk(real.outputs['Geometry'], out.inputs['Geometry'])
    return ng

def leaves_on(blob, leaf, seed, normal_src, spacing=0.21, density=110.0):
    me = bpy.data.meshes.new('leaves'); ob = bpy.data.objects.new('leaves', me)
    bpy.context.scene.collection.objects.link(ob)
    gn = ob.modifiers.new('scatter', 'NODES'); gn.node_group = scatter_group(blob, leaf, seed, spacing, density)
    dt = ob.modifiers.new('blob_normals', 'DATA_TRANSFER')
    dt.object = normal_src; dt.use_loop_data = True; dt.data_types_loops = {'CUSTOM_NORMAL'}
    dt.loop_mapping = 'POLYINTERP_NEAREST'          # "Nearest Face Interpolated"
    dt.use_object_transform = True
    bpy.context.view_layer.update()
    for m in list(ob.modifiers):
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_apply(modifier=m.name)
    return ob

def normal_source(blob):
    """A softer copy of the blob to borrow normals from: inflated + heavily smoothed, so the crown lights like one
    rounded shape rather than following every lump."""
    src = blob.copy(); src.data = blob.data.copy(); src.name = 'blob_normals'
    bpy.context.scene.collection.objects.link(src)
    for kind, kw in (('SMOOTH', dict(factor=1.0, iterations=10)), ('DISPLACE', dict(strength=0.1, mid_level=0.0))):
        m = src.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(m, k, v)
        with bpy.context.temp_override(object=src, active_object=src):
            bpy.ops.object.modifier_apply(modifier=m.name)
    for p in src.data.polygons: p.use_smooth = True
    return src

# ───────── colour ─────────
def colour(ob, P, part, rng, crown_c=None, crown_h=(0, 1)):
    me = ob.data
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    vals = [0.0] * (len(me.loops) * 4)
    z0, z1 = crown_h
    if part == 'trunk':
        bark_colours(me, P, rng, vals)
    elif part == 'blob':      # the filler under the leaves: same gradient, a touch darker
        for li, lp in enumerate(me.loops):
            v = me.vertices[lp.vertex_index].co
            c = grad3(P['grad'], (v.z - z0) / max(1e-3, z1 - z0) * 0.9)
            vals[li * 4:li * 4 + 4] = (*[x * 0.88 for x in c], 1)
    else:   # leaves: the crown gradient by height; each leaf only +-6% brightness so the crown reads as one shape
        rnd = me.attributes['leaf_rand'].data
        for li, lp in enumerate(me.loops):
            vi = lp.vertex_index; v = me.vertices[vi].co
            k = 0.94 + 0.12 * rnd[vi].value
            c = grad3(P['grad'], (v.z - z0) / max(1e-3, z1 - z0))
            vals[li * 4:li * 4 + 4] = (*[x * k for x in c], 1)
    attr.data.foreach_set('color', vals)
    me.color_attributes.active_color = attr

def bark_colours(me, P, rng, vals):
    """Bark from vertex colours: per-tree tint/brightness, dark furrows, lighter ridges, soft patches, a darker
    foot, moss creeping up one side of the base (broadleaf), dark horizontal streaks + rough dark foot (birch)."""
    from mathutils import noise
    kind = P['trunk']
    hexes = {'bark': (C.PAL['bark'], '#3A2716', '#9A7650'), 'birch': (C.PAL['birch'], '#3F3832', '#F4EFE2'),
             'spruce': ('#6E4532', '#331E13', '#9A6A50')}[kind]
    base, dark, light = (lin(h) for h in hexes)
    k = (1.22 if kind == 'bark' else 1.0) * (1 + rng.uniform(-0.12, 0.12))   # per-tree brightness (broadleaf lifted a bit)
    warm = rng.uniform(-0.06, 0.06)                        # per-tree warm/cool shift
    base = (base[0] * k * (1 + warm), base[1] * k, base[2] * k * (1 - warm))
    off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
    moss = lin(C.PAL['moss']); mdir = Vector((math.cos(rng.uniform(0, 6.3)), math.sin(rng.uniform(0, 6.3)), 0))
    gl = me.attributes.get('groove')
    for poly in me.polygons:
        fc = poly.center
        streak = kind == 'birch' and fc.z > 0.45 and noise.noise(Vector((fc.x * 2.5, fc.y * 2.5, fc.z * 5.0)) + off) > 0.3
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; v = me.vertices[vi].co
            g = gl.data[vi].value if gl else 0.5
            n = noise.noise(v * 1.4 + off)
            if kind == 'birch':
                # round 6: the bark is a painted texture (birch_bark_image); the vertex colour only adds a soft
                # furrow shade so the trunk's plates still read
                c = tuple(1.0 - 0.1 * g for _ in range(3))
            else:
                c = mix(base, dark, 0.95 * g ** 0.8)                # furrows
                c = mix(c, light, 0.65 * (1 - g) ** 1.5)            # ridge tops
                c = mix(c, dark if n > 0 else light, abs(n) * 0.35)  # patchiness
                c = mix(c, dark, max(0.0, 0.3 - v.z * 0.15))        # darker foot
                if kind == 'bark':
                    side = max(0.0, Vector((v.x, v.y, 0)).normalized().dot(mdir)) if v.xy.length > 1e-4 else 0
                    c = mix(c, moss, min(0.75, max(0.0, 1.1 - v.z * 0.9) * side * (0.6 + 0.4 * n) * (0.5 + 0.5 * (1 - g))))
            vals[li * 4:li * 4 + 4] = (*c, 1)

def vcol_material(name='tree_v2_smooth'):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.95
    try: b.inputs['Specular IOR Level'].default_value = 0.1
    except Exception: pass
    m.use_backface_culling = False          # leaves are single planes: two-sided in glTF (doubleSided)
    return m

# ───────── build ─────────
def crown_normals(ob, c, rad, own=None, k_rad=0.7, up=0.55):
    """Per-corner normal = blend of the crown ellipsoid's normal at that point (centre c, radii rad) and `own`
    (the transferred blob normal), so the whole canopy lights as one soft shape."""
    me = ob.data; out = []
    own = own or corner_normals(ob)
    for li, lp in enumerate(me.loops):
        v = me.vertices[lp.vertex_index].co - c
        e = Vector((v.x / rad.x ** 2, v.y / rad.y ** 2, v.z / rad.z ** 2))
        e = e.normalized() if e.length > 1e-6 else Vector((0, 0, 1))
        n = (e * k_rad + Vector(own[li]) * (1 - k_rad)).normalized()
        out.append(tuple((n + Vector((0, 0, up))).normalized()))   # lean up: the underside catches sky light, not ground
    return out

def corner_normals(ob):
    me = ob.data
    return [tuple(cn.vector) for cn in me.corner_normals]

def build(variant='round', seed=None, name=None):
    if variant.startswith('spruce'): return build_spruce(variant, seed, name)
    if '_v' in variant:
        kind, i = variant.rsplit('_v', 1); P = tree_params(kind, SEEDS[kind][int(i)])
    else:
        P = dict(VARIANTS[variant])
    seed = P['seed'] if seed is None else seed
    rng = random.Random(seed)
    cl = clump_layout(P, rng)
    if 'lean' in P:      # the crown sits over the leaning trunk
        a = rng.uniform(0, 2 * math.pi)
        P['lean_vec'] = Vector((math.cos(a), math.sin(a), 0)) * P['lean']
        sh = P['lean_vec'] * 1.15
        cl = [(c + sh, r) for c, r in cl]
    # limbs run from the fork into the centre of each lower puff
    lows = sorted(cl[1:], key=lambda x: x[0].z)[:3]
    tr, top, tips = trunk(P, rng, targets=[c.lerp(Vector((0, 0, c.z)), 0.25) for c, r in lows])
    bl = clump_blob(cl, rng)
    lf = leaf_mesh()
    lv = leaves_on(bl, lf, seed, bl)
    nleaf = trim_leaves(lv, cl)
    zs = [v.co.z for v in bl.data.vertices]; z0, z1 = min(zs), max(zs)
    print('PARTS', variant, 'trunk', tris(tr), 'blob', tris(bl), 'leaves', nleaf, 'crown z', round(z0, 2), round(z1, 2))
    facet_normals(tr); colour(tr, P, 'trunk', rng)
    norms = corner_normals(tr) + clump_shading(bl, P, cl, z0, z1, 'blob') + clump_shading(lv, P, cl, z0, z1, 'leaves')
    parts = [tr, bl, lv]
    n_trunk = len(tr.data.polygons)
    bpy.data.objects.remove(lf, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = tr
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name or f'tree_v2_{variant}'; ob.data.name = ob.name
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.normals_split_custom_set(norms)
    ob.data.materials.clear()
    if P['trunk'] == 'birch':
        birch_uvs(ob, P['height'], set(range(n_trunk)), P.get('uv_seed', 0))
        ob.data.materials.append(birch_material(bpy.data.images.get('birch_bark') or birch_bark_image()))
    else:
        ob.data.materials.append(vcol_material())
    for a in [a.name for a in ob.data.attributes if a.name in ('groove', 'leaf_rand', 'sk', 'sr', 'st')]:
        ob.data.attributes.remove(ob.data.attributes[a])
    return ob

# ───────── bushes (round 9): the round tree's crown method, low and small ─────────
BUSH_SEEDS = {'bush_round': (12, 23, 34), 'bush_flower': (14, 25, 36)}
BUSH_GRAD = ('#3A7458', '#4A9258', '#A9C957')           # the round trees' greens, a touch deeper at the foot
FLOWERS = ('#F08FB0', '#F6F1E6', '#E86F8E', '#F08FB0', '#F2C14E')

def bush_layout(kind, seed):
    r = random.Random(seed * 5 + 1)
    out = []
    if kind == 'bush_round':
        n = r.choice((3, 4, 4))
        R0 = r.uniform(0.55, 0.7)
        out.append((Vector((0, 0, R0 * 0.62)), Vector((R0, R0 * r.uniform(0.9, 1.0), R0 * 0.82))))
        a0 = r.uniform(0, 6.3)
        for j in range(n - 1):
            a = a0 + j * 2 * math.pi / (n - 1) + r.uniform(-0.4, 0.4)
            rr = r.uniform(0.38, 0.52); d = R0 * r.uniform(0.75, 1.0)
            out.append((Vector((math.cos(a) * d, math.sin(a) * d, rr * 0.55)), Vector((rr, rr, rr * 0.8))))
    else:
        R0 = r.uniform(0.48, 0.6)
        out.append((Vector((0, 0, R0 * 0.6)), Vector((R0 * 1.15, R0, R0 * 0.78))))
        a0 = r.uniform(0, 6.3)
        for j in range(r.choice((1, 2, 2))):
            a = a0 + j * 2.4 + r.uniform(-0.3, 0.3); rr = r.uniform(0.34, 0.45); d = R0 * r.uniform(0.85, 1.05)
            out.append((Vector((math.cos(a) * d, math.sin(a) * d, rr * 0.55)), Vector((rr, rr, rr * 0.78))))
    return out

def flowers_on(cl, rng, count):
    """Soft blossoms (round 10): tiny round petals (5-tri fans) as single dots or 3-5 petal clusters with a gold
    eye, sunk into the leaf layer of the upper puffs. Shaded with the puff normal; each petal is paler at its
    middle than at its rim, so it reads soft, not like a flat sticker."""
    bm = bmesh.new(); vcol = []; vnrm = []; polys_n = []
    def fan(ctr, n, t, b, r, c_mid, c_rim, k=5, rot=0.0):
        m = bm.verts.new(ctr); vcol.append(c_mid); vnrm.append(n)
        ring = []
        for q in range(k):
            a = rot + q * 2 * math.pi / k
            ring.append(bm.verts.new(ctr + (t * math.cos(a) + b * math.sin(a)) * r)); vcol.append(c_rim); vnrm.append(n)
        for q in range(k):
            f = bm.faces.new((m, ring[q], ring[(q + 1) % k]))
            f.normal_update()
            if f.normal.dot(n) < 0: f.normal_flip()
    eye = lin('#F2C14E'); made = 0; tries = 0
    while made < count and tries < count * 6:
        tries += 1
        c, rad = rng.choice(cl)
        d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), abs(rng.gauss(0, 1)) + 0.15)).normalized()
        if d.z < 0.1: continue
        sink = rng.uniform(1.0, 1.07)                                 # inside the leaf layer (leaves reach ~1.1)
        p = c + Vector((d.x * rad.x, d.y * rad.y, d.z * rad.z)) * sink
        if any(clump_d(p, c2, r2) < 1.0 for c2, r2 in cl if (c2 - c).length > 1e-6): continue
        n = clump_n(p, c, rad)
        sn = (n + Vector((0, 0, 0.5))).normalized()                    # shading normal: the puff's, lifted a little
        t = n.orthogonal().normalized(); b = n.cross(t)
        base = lin(rng.choice(FLOWERS))
        rim = tuple(x * 0.78 for x in base); mid = tuple(min(1.0, x * 1.12 + 0.03) for x in base)
        s = rng.uniform(0.6, 1.25)                                     # varied size
        if rng.random() < 0.4:                                         # a single soft dot
            fan(p, sn, t, b, 0.04 * s, mid, rim, rot=rng.uniform(0, 6.3))
        else:                                                          # 3-5 petals round a gold eye
            np_ = rng.randint(3, 5); pr = 0.034 * s; rot = rng.uniform(0, 6.3)
            for q in range(np_):
                a = rot + q * 2 * math.pi / np_
                off = (t * math.cos(a) + b * math.sin(a)) * pr * 0.95
                fan(p + off - n * 0.006, sn, t, b, pr, mid, rim, rot=a)
            fan(p + n * 0.006, sn, t, b, pr * 0.45, eye, tuple(x * 0.85 for x in eye), k=4, rot=rot)
        made += 1
    me = bpy.data.meshes.new('flowers'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('flowers', me); bpy.context.scene.collection.objects.link(ob)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = []; norms = []
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            vals += [*vcol[vi], 1]; norms.append(tuple(vnrm[vi]))
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr
    return ob, norms

def build_bush(kind='bush_round', i=0):
    seed = BUSH_SEEDS[kind][i]; rng = random.Random(seed)
    P = dict(grad=BUSH_GRAD, height=1.2)
    cl = [(c * 1.35, r * 1.35) for c, r in bush_layout(kind, seed)]   # about the old kit bushes' size
    bl = clump_blob(cl, rng, subdiv=2, cut=False)   # coarse puffs leave holes when cut: keep them whole (inside faces are hidden)
    lf = leaf_mesh(L=0.44, W=0.32)
    lv = leaves_on(bl, lf, seed, bl, spacing=0.2, density=130.0)
    nleaf = trim_leaves(lv, cl, max_out=0.12)
    # drop leaves (and blob) that would sit under the ground
    bm = bmesh.new(); bm.from_mesh(bl.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < -0.02], context='FACES'); bm.to_mesh(bl.data); bm.free()
    bm = bmesh.new(); bm.from_mesh(lv.data); bm.verts.ensure_lookup_table()   # whole leaves (8 verts each) only
    dead = []
    for g in range(len(bm.verts) // 8):
        vs = bm.verts[g * 8:g * 8 + 8]
        if sum(v.co.z for v in vs) / 8 < 0.04: dead += vs
    bmesh.ops.delete(bm, geom=dead, context='VERTS'); bm.to_mesh(lv.data); bm.free()
    zs = [v.co.z for v in bl.data.vertices]; z0, z1 = 0.0, max(zs)
    norms = clump_shading(bl, P, cl, z0, z1, 'blob') + clump_shading(lv, P, cl, z0, z1, 'leaves')
    parts = [bl, lv]
    if kind == 'bush_flower':
        fl, fn = flowers_on(cl, rng, rng.randint(30, 40)); parts.append(fl); norms += fn
    bpy.data.objects.remove(lf, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = bl
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = f'{kind}_v{i}'; ob.data.name = ob.name
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.normals_split_custom_set(norms)
    ob.data.materials.clear(); ob.data.materials.append(vcol_material())
    for a in [a.name for a in ob.data.attributes if a.name in ('leaf_rand',)]:
        ob.data.attributes.remove(ob.data.attributes[a])
    print('BUSH', kind, i, seed, 'leaves', nleaf, 'tris', tris(ob))
    return ob

# ───────── spruce: many feathery sprays round a tapered trunk ─────────
SPRUCE = {
    # branch-built spruce (round 6): whorls of one frond mesh round a dark inner cone. grad = bottom -> middle -> top
    # of the tree; under = the inner cone / shade near the trunk
    'spruce':   dict(seed=11, height=6.6, trunk='spruce', grad=('#24564A', '#3E8556', '#A6CB60'), under='#183A30',
                     whorls=6, z0=1.75, len0=2.75, len1=0.85),
    'spruce_b': dict(seed=31, height=6.2, trunk='spruce', grad=('#24564A', '#3E8556', '#A6CB60'), under='#183A30',
                     whorls=5, z0=1.7, len0=2.6, len1=0.85),
}

def _strip(bm, A, B, flip):
    """Triangulate between two polylines given as [(t, vert)], walking both by their t (handles unequal counts)."""
    i = j = 0
    while i < len(A) - 1 or j < len(B) - 1:
        adv_a = j >= len(B) - 1 or (i < len(A) - 1 and A[i + 1][0] <= B[j + 1][0])
        if adv_a: tri = (A[i][1], A[i + 1][1], B[j][1]); i += 1
        else: tri = (A[i][1], B[j + 1][1], B[j][1]); j += 1
        if len(set(tri)) == 3: bm.faces.new(tri[::-1] if flip else tri)

def spray(bm, M, L, rng, layers, rnd, teeth=8, segs=4, droop=0.18, hang=0.42, twig=False):
    """ONE spruce spray, in local space along +X (length L), transformed by M into bm.
       - a short bare woody twig (3-sided prism) from the trunk to where the green starts
       - the midrib: reddish-brown vertices down the centre (vertex colour), rising a touch then drooping to the tip
       - a frond on each side: a narrow dark band next to the rib, then the blade hanging `hang` rad below the
         horizontal, its outer edge a zigzag of `teeth` forward-swept points (the feathery side sprays), widest about
         40% along, narrowing to a pointed drooping tip. The lobe points hang a little lower than the blade.
       Cost per spray: 6 + 2 * (3 * segs + 2 * teeth) tris (62 with the defaults)."""
    sk, sr, st = layers
    W = 0.46 * L
    t0 = 0.12 if twig else 0.04
    def rib(t):
        return Vector((t * L, 0.05 * L * t * t * rnd[0], 0.05 * L * t - droop * L * t ** 2.2))
    def width(t):
        u = (t - t0) / (1 - t0)
        return W * max(0.0, math.sin(math.pi * min(1.0, u * 0.82 + 0.1))) ** 0.7 * (1 - 0.3 * u)
    def new(co, kind, t):
        v = bm.verts.new(M @ co); v[sk] = kind; v[sr] = rnd[1]; v[st] = t
        return v
    def side_pt(t, frac, sgn, extra=0.0):
        w = width(t) * frac; hh = hang + extra * frac
        return rib(min(1.0, t)) + Vector((0, sgn * w * math.cos(hh), -w * math.sin(hh)))
    a, b = rib(0.0), rib(t0)
    r0, r1 = 0.03 * (L / 1.6) + 0.012, 0.016
    if twig:   # bare woody twig at the base (only worth it for close-ups; on the tree it is inside the crown)
        ring0 = [new(a + Vector((0, math.cos(k * 2.094) * r0, math.sin(k * 2.094) * r0)), 0, 0.0) for k in range(3)]
        ring1 = [new(b + Vector((0, math.cos(k * 2.094) * r1, math.sin(k * 2.094) * r1)), 0, t0) for k in range(3)]
        for k in range(3): bm.faces.new((ring0[k], ring0[(k + 1) % 3], ring1[(k + 1) % 3], ring1[k]))
    ts = [t0 + (1 - t0) * i / segs for i in range(segs + 1)]
    R = [(t, new(rib(t), 0, t)) for t in ts]
    for sgn in (1, -1):
        I = [(t, new(side_pt(t, 0.09, sgn), 1, t)) for t in ts[:-1]] + [R[-1]]
        E = []
        for j in range(teeth):
            tv = t0 + (1 - t0) * j / teeth
            E.append((tv, new(side_pt(tv, 0.64 + rng.uniform(-0.06, 0.06), sgn, 0.12), 2, tv)))
            tp = t0 + (1 - t0) * (j + 0.85) / teeth
            E.append((tp, new(side_pt(tp - 0.05, 1.0 + rng.uniform(-0.1, 0.12), sgn, 0.2) + Vector((0.06 * L / teeth, 0, 0)), 3, tp)))
        E.append(R[-1])
        _strip(bm, R, I, sgn < 0)
        _strip(bm, I, E, sgn < 0)

def spruce_sprays(P, rng, trunk_top):
    """Whorls of sprays up the trunk: long and drooping at the bottom, short and lifted toward the tip; random yaw,
    pitch, roll, size and droop so no two match. Returns (object, envelope radius function)."""
    bm = bmesh.new()
    layers = (bm.verts.layers.float.new('sk'), bm.verts.layers.float.new('sr'), bm.verts.layers.float.new('st'))
    H = P['height']; z0 = 1.35; n = P['whorls']
    def length(h): return 0.6 + (P['base_r'] - 0.6) * (1 - h) ** 0.9
    count = 0
    for wi in range(n):
        h = wi / (n - 1)
        z = z0 + (H - 0.55 - z0) * h ** 0.92 + rng.uniform(-0.06, 0.06)
        k = max(4, round(9 - 4.5 * h))
        ph = rng.uniform(0, 6.3)
        for j in range(k):
            yaw = ph + 2 * math.pi * j / k + rng.uniform(-0.25, 0.25)
            L = length(h) * rng.uniform(0.85, 1.12)
            pitch = math.radians(rng.uniform(-22, -10) + 14 * h)         # angled down (less so toward the top)
            roll = math.radians(rng.uniform(-12, 12))
            M = Matrix.Translation((0, 0, z)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(-pitch, 4, 'Y') @ Matrix.Rotation(roll, 4, 'X')
            spray(bm, M, L, rng, layers, (rng.uniform(-1, 1), rng.random()), teeth=9 if L > 1.3 else 7 if L > 0.9 else 5,
                  segs=3 if L > 0.9 else 2, droop=rng.uniform(0.26, 0.36) * (1.15 - 0.45 * h), hang=0.62)
            count += 1
    # leader: a few short sprays turned up round the tip
    for j in range(3):
        yaw = 2 * math.pi * j / 3 + rng.uniform(-0.3, 0.3)
        M = Matrix.Translation((0, 0, H - 0.75)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(-math.radians(62), 4, 'Y')
        spray(bm, M, 0.75, rng, layers, (rng.uniform(-1, 1), rng.random()), teeth=4, segs=2, droop=0.05)
        count += 1
    me = bpy.data.meshes.new('sprays'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('sprays', me); bpy.context.scene.collection.objects.link(ob)
    print('SPRAYS', count)
    return ob, length

def spruce_cone(P, length, sides, rings, scale, z_lo, name, cap=True):
    """Envelope cone of the crown (radius from the spray length per height), used both as the dark filler inside
    (scale < 1) and, smooth and a bit bigger, as the normal source."""
    bm = bmesh.new(); H = P['height']
    rs = []
    for i in range(rings + 1):
        t = i / rings; z = z_lo + (H - z_lo) * t
        h = min(1.0, max(0.0, (z - 0.95) / (H - 0.55 - 0.95)))
        r = length(h) * scale if i < rings else 0.0
        ring = [bm.verts.new((math.cos(2 * math.pi * k / sides) * r, math.sin(2 * math.pi * k / sides) * r, z)) for k in range(sides)] if i < rings else [bm.verts.new((0, 0, H + 0.05))]
        rs.append(ring)
    for a, b in zip(rs, rs[1:]):
        for k in range(sides):
            if len(b) == 1: bm.faces.new((a[k], a[(k + 1) % sides], b[0]))
            else: bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    if cap: bm.faces.new(list(reversed(rs[0])))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

def spruce_trunk(P, rng):
    bm = bmesh.new(); H = P['height']
    lean = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized() * 0.05
    path, radii = [], []
    n = 7
    for i in range(n + 1):
        t = i / n
        path.append(Vector((lean.x * t, lean.y * t, -0.05 + t * (H - 0.7))))
        radii.append(0.24 * (1 - t) + 0.02 * t + 0.12 * max(0, 1 - t * 7) ** 2)
    _tube(bm, path, radii, 12, rng, ridge=0.14, twist=0.04, nz=0.06)
    # the core is just wood: a few short bare twig stubs on the trunk inside the crown (3-sided, 6 tris each)
    r2 = random.Random(P['seed'] * 7 + 1)
    for j in range(10):
        t = r2.uniform(0.25, 0.65); z = -0.05 + t * (H - 0.15); a = r2.uniform(0, 6.3)
        rt = 0.24 * (1 - t) + 0.02 * t
        d = Vector((math.cos(a), math.sin(a), r2.uniform(-0.5, -0.1))).normalized()
        base = Vector((lean.x * t, lean.y * t, z))
        _tube(bm, [base, base + d * r2.uniform(0.35, 0.6)], [rt * 0.35, 0.012], 3, r2, cap_top=False)
    me = bpy.data.meshes.new('trunk'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('trunk', me); bpy.context.scene.collection.objects.link(ob)
    return ob

def spruce_colours(ob, P, rng):
    """Rib reddish-brown, frond dark near the rib -> mid green -> light olive lobe tips; per-spray shade; inner/lower
    sprays darker, the top lighter."""
    me = ob.data; H = P['height']
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    rib, inner, mid, tip, top = (lin(P[k]) for k in ('rib', 'inner', 'mid', 'tip', 'top_tint'))
    sk = me.attributes['sk'].data; sr = me.attributes['sr'].data
    for li, lp in enumerate(me.loops):
        vi = lp.vertex_index; v = me.vertices[vi].co; kind = sk[vi].value; r = sr[vi].value
        green = mix(inner, mid, 0.35 + 0.4 * r)
        if kind < 0.5: c = mix(rib, green, 0.35)
        elif kind < 1.5: c = mix(inner, green, 0.4)
        elif kind < 2.5: c = mix(green, tip, 0.2 + 0.2 * r)
        else: c = mix(green, tip, 0.6 + 0.35 * r)
        h = min(1.0, max(0.0, v.z / H))
        c = mix(c, inner, max(0.0, 0.35 - h * 0.5))                 # lower sprays in the shade
        c = mix(c, top, max(0.0, h - 0.7) * 0.8 * (kind / 3))        # sunlit top
        vals[li * 4:li * 4 + 4] = (*c, 1)
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr

def flat_colour(ob, hexv):
    me = ob.data; c = lin(hexv)
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    attr.data.foreach_set('color', [*c, 1] * len(me.loops)); me.color_attributes.active_color = attr

def spruce_tier(bm, L, P, rng, zr, zt, R, last, sides=22, ti=0):
    """One tier: a smooth drooping cone (concave profile) from the trunk out to an uneven, lobed rim whose lobes
    droop lower; a dark underside skin from the rim back up to the trunk (normals down: the shadow under the
    overhang); a few big chunky needle cards hanging down off the lobes. Vertex layers: kind (0 cone, 1 card,
    2 underside), u (0 top of tier .. 1 rim, >1 down a card), nx/ny/nz (the normal to use)."""
    kl, ul, nx, ny, nz_ = L
    a0 = rng.uniform(0, 6.3); nlobe = rng.choice((5, 6, 7)); ph2 = rng.uniform(0, 6.3)
    def lobe(a): return 0.11 * math.sin(nlobe * (a - a0)) + 0.05 * math.sin((2 * nlobe + 1) * a + ph2)
    til = bm.verts.layers.float.get('ti')
    def put(co, kind, u, n):
        v = bm.verts.new(co); v[kl] = kind; v[ul] = u; v[nx], v[ny], v[nz_] = n.x, n.y, n.z; v[til] = ti
        return v
    def prof(t, a):
        """point + outward normal at fraction t (0 trunk .. 1 rim), angle a."""
        f = lobe(a) * min(1.0, t * 1.6)
        r = (0.07 + (R - 0.07) * t) * (1 + f)
        z = zt - (zt - zr) * t ** 1.5 - max(0.0, f) * R * 0.55 * t ** 2 + min(0.0, f) * R * 0.15 * t ** 2
        dz = (zt - zr) * 1.5 * t ** 0.5
        rad = Vector((math.cos(a), math.sin(a), 0))
        n = (rad * dz + Vector((0, 0, R))).normalized()
        return Vector((math.cos(a) * r, math.sin(a) * r, z)), n, rad
    def close(ring): return ring + [(1.0, ring[0][1])]
    rings = []
    for t in (0.0, 0.3, 0.6, 0.85, 1.0):
        ns = sides if t < 0.8 else sides * 2
        rings.append([(k / ns, put(prof(t, a0 + 2 * math.pi * k / ns)[0], 0, t, prof(t, a0 + 2 * math.pi * k / ns)[1])) for k in range(ns)])
    for A, B in zip(rings, rings[1:]):
        _strip(bm, close(A), close(B), False)
    # underside: the cone's own rings (same xy, same triangulation) dropped down, little at the rim and more
    # toward the trunk, so it always stays under the top surface; normals face down (the shadow under the tier)
    und = []
    for ring, t in zip(rings[::-1], (1.0, 0.85, 0.6, 0.3, 0.0)):
        drop = 0.015 + (zt - zr) * 0.45 * (1 - t)
        def dn(v):   # down and a little out; the rim keeps the cone's (lit) normal so the edge shows no dark line
            if t == 1.0: return Vector((v[nx], v[ny], v[nz_]))
            return (Vector((0, 0, -1)) + Vector((v.co.x, v.co.y, 0)).normalized() * 0.35).normalized() if v.co.xy.length > 1e-4 else Vector((0, 0, -1))
        und.append([(q, put(v.co - Vector((0, 0, drop)), 2, t, dn(v))) for q, v in ring])
    for A, B in zip(und, und[1:]):
        _strip(bm, close(A), close(B), True)
    # chunky needle cards hanging off the lobes (fewer, bigger), angled down
    nc = 0 if last else max(5, round(nlobe + R * 2))
    for c in range(nc):
        a = a0 + 2 * math.pi * (c + rng.uniform(-0.2, 0.2)) / nc
        co, n, rad = prof(0.9, a)
        c1, _, _ = prof(1.0, a)
        side = Vector((-rad.y, rad.x, 0))
        w = rng.uniform(0.5, 0.65) * (0.6 + 0.4 * R / 2.2); ln = rng.uniform(0.45, 0.65) * (0.65 + 0.35 * R / 2.2)
        da = w * 0.5 / R
        # base corners and shoulders follow the tier surface (just under it), then the card carries on past the
        # rim, a little steeper than the tier: it hangs below the edge
        slope = (c1 - co); pitch = math.atan2(-slope.z, slope.xy.length) + math.radians(rng.uniform(6, 16))
        d = (rad * math.cos(pitch) - Vector((0, 0, math.sin(pitch)))).normalized()
        def under(t, aa, k=0.07):
            p_, n_, _ = prof(t, aa); return p_ - n_ * k
        bl, br = put(under(0.84, a - da), 1, 0.95, n), put(under(0.84, a + da), 1, 0.95, n)
        sl, sr = put(under(1.0, a - da * 1.1, 0.04) + d * 0.05, 1, 1.1, n), put(under(1.0, a + da * 1.1, 0.04) + d * 0.05, 1, 1.1, n)
        o = under(1.0, a, 0.04)
        nt = put(o + d * ln * 0.6, 1, 1.2, n)
        tl, tr_ = put(o + d * ln - side * w * 0.3, 1, 1.3, n), put(o + d * ln * 0.92 + side * w * 0.32, 1, 1.3, n)
        for f in ((bl, br, sr, sl), (sl, sr, nt), (sl, nt, tl), (nt, sr, tr_)):
            bm.faces.new(f)

def frond(bm, M, L, layers, rng, droop=0.24, curl=0.16, stations=10, nsc=4, wk=1.0):
    """One spruce branch: a flat tapered frond along +X (widest a little before the middle, pointed tip), drooping
    then curving back up at the end, a slight fold along the midrib, gently scalloped edges. Built straight into
    bm through the matrix M. Layers: t (0 base .. 1 tip), e (0 midrib .. 1 edge), kind (0 frond)."""
    tl, el, kl = layers
    W = 0.42 * L * wk
    def pt(t, side):
        w = W * (math.sin(math.pi * t ** 0.85) ** 0.9 + 0.1 * (1 - t))
        w *= 1 - 0.09 * (0.5 - 0.5 * math.cos(2 * math.pi * nsc * t))        # gentle scallops (not teeth)
        z = L * (-droop * math.sin(0.75 * math.pi * t) + curl * t ** 4) - 0.38 * w * abs(side)   # folded along the midrib
        return Vector((t * L, side * w, z))
    def new(co, t, e):
        v = bm.verts.new(M @ co); v[tl] = t; v[el] = e; v[kl] = 0
        return v
    rows = []
    for i in range(stations):
        t = i / stations
        rows.append((new(pt(t, -1), t, 1), new(pt(t, 0), t, 0), new(pt(t, 1), t, 1)))
    tip = new(pt(1.0, 0), 1.0, 0)
    for (l0, m0, r0), (l1, m1, r1) in zip(rows, rows[1:]):
        bm.faces.new((l1, m1, m0, l0)); bm.faces.new((m1, r1, r0, m0))
    l0, m0, r0 = rows[-1]
    bm.faces.new((tip, m0, l0)); bm.faces.new((r0, m0, tip))

def inner_cone(bm, layers, P, lens, zs, sides=14):
    """Slim dark cone inside the branches (blocks the view through the gaps); kind 1."""
    tl, el, kl = layers
    H = P['height']
    prof = [(zs[0] - 0.35, 0.02)] + [(z - 0.3, l * 0.34) for z, l in zip(zs, lens)] + [(H - 0.5, 0.05)]
    prof[1] = (prof[1][0], prof[1][1] * 0.9)
    rings = []
    for z, r in prof:
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            v = bm.verts.new(Vector((math.cos(a) * r, math.sin(a) * r, z))); v[tl] = 0; v[el] = 0; v[kl] = 1
            ring.append(v)
        rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((A[k], A[(k + 1) % sides], B[(k + 1) % sides], B[k]))

def build_spruce(variant='spruce', seed=None, name=None):
    """Spruce from branches: one frond mesh copied into 5-6 whorls of 5-7 round a barked trunk, shrinking toward the
    top, rotated between whorls, a leader at the top, and a slim dark inner cone so the gaps don't show through.
    Normals point out from the trunk axis (the tree lights like one soft cone); vertex colours carry the height
    gradient, lighter branch tips, darker near the trunk (the game darkens the branches' undersides: material
    name *backdark*)."""
    P = dict(SPRUCE[variant]); seed = P['seed'] if seed is None else seed
    rng = random.Random(seed)
    H = P['height']
    tr = spruce_trunk(P, rng)
    bm = bmesh.new()
    layers = tuple(bm.verts.layers.float.new(k) for k in ('t', 'e', 'kind'))
    nw = P['whorls']; z0, z1 = P['z0'], H - 1.05
    zs, lens = [], []
    yaw0 = rng.uniform(0, 6.3)
    nb_total = 0
    for i in range(nw):
        h = i / (nw - 1)
        z = z0 + (z1 - z0) * h ** 0.92 + rng.uniform(-0.06, 0.06)
        Lw = P['len1'] + (P['len0'] - P['len1']) * (1 - h)
        zs.append(z); lens.append(Lw)
        n = 7 if i < 3 else 6 if i < nw - 1 else 5
        yaw0 += math.pi / n + rng.uniform(-0.2, 0.2)
        for j in range(n):
            yaw = yaw0 + 2 * math.pi * j / n + rng.uniform(-0.18, 0.18)
            L = Lw * rng.uniform(0.88, 1.08)
            pitch = math.radians(rng.uniform(6, 14) + 4 * h)                # base tilts down a little
            roll = math.radians(rng.uniform(-22, 22))
            M = (Matrix.Translation((math.cos(yaw) * 0.08, math.sin(yaw) * 0.08, z + rng.uniform(-0.08, 0.08)))
                 @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(pitch, 4, 'Y') @ Matrix.Rotation(roll, 4, 'X'))
            frond(bm, M, L, layers, rng, droop=rng.uniform(0.17, 0.24) + 0.06 * h, curl=rng.uniform(0.12, 0.2))
            nb_total += 1
    # top: a small whorl tilted up, and the leader
    zt = H - 0.62
    for j in range(4):
        yaw = yaw0 + 0.4 + 2 * math.pi * j / 4
        M = Matrix.Translation((0, 0, zt)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(math.radians(12), 4, 'Y')
        frond(bm, M, 0.75, layers, rng, droop=0.12, curl=0.1, stations=6, nsc=2)
    M = Matrix.Translation((0, 0, H - 0.9)) @ Matrix.Rotation(yaw0, 4, 'Z') @ Matrix.Rotation(math.radians(-86), 4, 'Y')
    frond(bm, M, 0.9, layers, rng, droop=0.0, curl=0.0, stations=6, nsc=2, wk=0.4)
    inner_cone(bm, layers, P, lens, zs)
    me = bpy.data.meshes.new('branches'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    sp = bpy.data.objects.new('branches', me); bpy.context.scene.collection.objects.link(sp)
    # colours
    under = lin(P['under']); light = lin(P['grad'][2])
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    A = me.attributes; ta, ea, ka = A['t'].data, A['e'].data, A['kind'].data
    norms = []
    for li, lp in enumerate(me.loops):
        vi = lp.vertex_index; v = me.vertices[vi].co; t = ta[vi].value; k = ka[vi].value
        c = grad3(P['grad'], v.z / H)
        if k > 0.5:
            c = mix(c, under, 0.8)
        else:
            c = mix(c, light, 0.42 * t ** 1.6)                        # lighter toward the tip
            c = mix(c, under, 0.6 * (1 - t) ** 2.2)                   # darker toward the trunk
            c = tuple(x * (1.0 - 0.06 * ea[vi].value) for x in c)     # edges a touch darker than the midrib
        vals[li * 4:li * 4 + 4] = (*c, 1)
        rad = Vector((v.x, v.y, 0))
        n = (rad.normalized() * 0.82 + Vector((0, 0, 0.58))).normalized() if rad.length > 1e-4 else Vector((0, 0, 1))
        norms.append(tuple(n))
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr
    print('PARTS', variant, 'trunk', tris(tr), 'branches', nb_total, 'crown tris', tris(sp))
    facet_normals(tr); _trunk_colour(tr, P, rng)
    norms = corner_normals(tr) + norms
    bpy.ops.object.select_all(action='DESELECT')
    tr.select_set(True); sp.select_set(True); bpy.context.view_layer.objects.active = tr
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name or f'tree_v2_{variant}'; ob.data.name = ob.name
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.normals_split_custom_set(norms)
    ob.data.materials.clear(); ob.data.materials.append(vcol_material('tree_v2_smooth_backdark'))
    for a in [a.name for a in ob.data.attributes if a.name in ('groove', 't', 'e', 'kind')]:
        ob.data.attributes.remove(ob.data.attributes[a])
    return ob

# ───────── birch bark: a small painted texture (round 6) ─────────
BARK_V = 0.88      # trunk/limbs use v 0..BARK_V of the texture (by height); above that it is plain white (the
                   # crown samples it, so the vertex colours show unchanged)
def birch_bark_image(seed=7, w=256, h=1024):
    """Paint the birch bark: warm off-white with a little mottling, many thin near-black horizontal dashes
    (lenticels) of varying length, clustered, some wrapping a good way round; one or two dark V branch scars; a
    darker, rougher grey-brown foot. Returns a packed bpy image."""
    import numpy as np
    from mathutils import noise
    rng = random.Random(seed)
    img = np.ones((h, w, 3), dtype=np.float32)
    base = np.array(lin('#F2E4CB'), dtype=np.float32)
    warm = np.array(lin('#E4CFAE'), dtype=np.float32)
    ink = np.array(lin('#211B18'), dtype=np.float32)
    foot = np.array(lin('#5A4D40'), dtype=np.float32)
    top = int(h * BARK_V)
    off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), 0))
    for y in range(top):
        for x in range(w):
            u, v = x / w, y / top
            # tileable round the trunk: sample noise on a circle
            p = Vector((math.cos(u * 6.2832) * 1.3, math.sin(u * 6.2832) * 1.3, v * 14)) + off
            n = noise.noise(p) * 0.5 + 0.5
            c = base * (1 - 0.35 * n) + warm * (0.35 * n)
            # darker, rougher patches near the foot (patchy, fading out by ~15% of the height)
            f = max(0.0, 1 - v / 0.15) ** 1.2
            if f > 0:
                r = noise.noise(p * 3.1 + Vector((7, 3, 1))) * 0.5 + 0.5
                k = min(1.0, f * (0.55 + 0.9 * r))
                c = c * (1 - k) + foot * k
            img[y, x] = c
    def dash(cx, cy, L, th, dark=1.0):
        for dy in range(th):
            yy = cy + dy
            if yy < 0 or yy >= top: continue
            for dx in range(-L // 2, L // 2 + 1):
                xx = (cx + dx) % w
                e = abs(dx) / (L / 2 + 1e-6)
                a = dark * (1.0 if e < 0.75 else 1 - (e - 0.75) / 0.25) * (0.75 if dy in (0, th - 1) and th > 2 else 1)
                img[yy, xx] = img[yy, xx] * (1 - a) + ink * a
    # lenticels: clustered dashes, wider than tall
    centres = [(rng.uniform(0, w), rng.uniform(top * 0.1, top * 0.98)) for _ in range(34)]
    for _ in range(540):
        if rng.random() < 0.7:
            cx, cy = rng.choice(centres); cx += rng.gauss(0, 22); cy += rng.gauss(0, 26)
        else:
            cx, cy = rng.uniform(0, w), rng.uniform(top * 0.08, top)
        L = int(rng.choice((rng.uniform(6, 18), rng.uniform(6, 18), rng.uniform(18, 46), rng.uniform(40, 90))))
        dash(int(cx), int(cy), L, rng.choice((2, 2, 3, 3, 4)), rng.uniform(0.8, 1.0))
    # V-shaped branch scars (point down), one or two
    for _ in range(rng.choice((1, 2))):
        cx, cy = rng.uniform(0, w), rng.uniform(top * 0.2, top * 0.32)   # on the main trunk, below the fork
        arm = rng.uniform(26, 38)
        for i in range(int(arm)):
            for sgn in (-1, 1):
                x = cx + sgn * i * 0.9; y = cy + i * 0.9
                for t in range(7):
                    yy = int(y) + t - 1 + (1 if i < 3 else 0)
                    if 0 <= yy < top: img[yy, int(x) % w] = ink
    im = bpy.data.images.new('birch_bark', w, h, alpha=False)
    px = np.ones((h, w, 4), dtype=np.float32); px[:, :, :3] = img
    # Blender images are stored linear for float -> keep as sRGB byte image: write gamma-encoded values
    srgb = np.where(px[:, :, :3] <= 0.0031308, px[:, :, :3] * 12.92, 1.055 * np.power(np.clip(px[:, :, :3], 0, 1), 1 / 2.4) - 0.055)
    px[:, :, :3] = srgb
    im.pixels.foreach_set(px.ravel())
    path = os.path.join(EXPORTS, 'birch_bark.png')
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    im.pack()
    return im

def birch_material(img):
    m = bpy.data.materials.get('tree_v2_smooth_birch')
    if m: return m
    m = bpy.data.materials.new('tree_v2_smooth_birch'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Linear'
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tx.outputs['Color'], mul.inputs[6]); nt.links.new(a.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.95
    try: b.inputs['Specular IOR Level'].default_value = 0.1
    except Exception: pass
    m.use_backface_culling = False
    return m

def birch_uvs(ob, H, trunk_polys, uv_seed=0):
    """UV: u = angle round the trunk axis (seam fixed per face), v = height; every other face -> the white corner."""
    me = ob.data
    uv = me.uv_layers.new(name='UVMap')
    r_ = random.Random(uv_seed); u_off = r_.random(); u_sgn = r_.choice((-1, 1))   # per-variant bark: shift/mirror round the trunk
    for p in me.polygons:
        if p.index in trunk_polys:
            us = [(math.atan2(me.vertices[me.loops[li].vertex_index].co.y, me.vertices[me.loops[li].vertex_index].co.x) / (2 * math.pi)) % 1.0 for li in p.loop_indices]
            if max(us) - min(us) > 0.5: us = [u + 1.0 if u < 0.5 else u for u in us]
            for li, u in zip(p.loop_indices, us):
                z = me.vertices[me.loops[li].vertex_index].co.z
                uv.data[li].uv = (u_off + u_sgn * u * 2.0, min(BARK_V - 0.004, max(0.002, z / H * BARK_V)))
        else:
            for li in p.loop_indices: uv.data[li].uv = (0.5, 0.95)

def facet_normals(ob, k=0.6):
    """Corner normals = mix of the smooth vertex normal and the face normal (k = face share): the trunk's ridges
    read as chunky bark plates while the trunk outline still shades round."""
    me = ob.data; out = []
    for p in me.polygons:
        for li in p.loop_indices:
            vn = me.vertices[me.loops[li].vertex_index].normal
            out.append(tuple((vn * (1 - k) + p.normal * k).normalized()))
    me.normals_split_custom_set(out)

def _trunk_colour(ob, P, rng):
    me = ob.data
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    bark_colours(me, P, rng, vals)
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr

def single_spray(variant='spruce', L=1.4, seed=5):
    """One spray on its own (for the close-up render), coloured like on the tree, normals left as modelled."""
    P = dict(SPRUCE[variant]); rng = random.Random(seed)
    bm = bmesh.new()
    layers = (bm.verts.layers.float.new('sk'), bm.verts.layers.float.new('sr'), bm.verts.layers.float.new('st'))
    spray(bm, Matrix(), L, rng, layers, (0.4, 0.5), teeth=9, segs=3, droop=0.18, twig=True)
    me = bpy.data.meshes.new('spray'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('spray', me); bpy.context.scene.collection.objects.link(ob)
    P['height'] = 3.0
    spruce_colours(ob, P, rng); ob.data.materials.append(vcol_material())
    return ob

def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)

def export(ob, path):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_normals=True, export_vertex_color='MATERIAL',
                              export_materials='EXPORT')

def bbox(ob):
    vs = [ob.matrix_world @ v.co for v in ob.data.vertices]
    return [round(max(v[i] for v in vs) - min(v[i] for v in vs), 2) for i in range(3)]

# ───────── renders ─────────
def ground_and_light(samples):
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0)); g = bpy.context.object
    m = bpy.data.materials.new('ground'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.08; nz.inputs['Detail'].default_value = 2
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*lin(C.PAL['rough_dk']), 1); ramp.color_ramp.elements[1].color = (*lin(C.PAL['rough_lt']), 1)
    ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[1].position = 0.65
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 1.0
    g.data.materials.append(m)
    sun, sd = C.add_sun(elev_deg=27, azim_deg=-40, energy=4.6)
    C.setup_world(sd, strength=0.9)

def golfer(loc, rot_deg):
    p = os.path.join(GAME, 'core', 'art', 'assets', 'golfers', 'G1.glb')
    if not os.path.exists(p): return
    bpy.ops.import_scene.gltf(filepath=p)
    root = next(o for o in bpy.context.selected_objects if o.parent is None)
    for o in bpy.data.objects:
        if o.name in ('club_chipper', 'club_putter'): o.hide_render = True
    root.location = loc; root.rotation_euler = (0, 0, math.radians(rot_deg))

def render(out, cam_loc, target, lens, samples, res=(1600, 900)):
    scene = bpy.context.scene
    bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam
    cam.location = cam_loc; C.look_at(cam, target); cam.data.lens = lens; cam.data.clip_end = 600
    C.setup_render(out, samples=samples, res=res)
    try: scene.eevee.use_shadows = True; scene.eevee.shadow_ray_count = 1; scene.eevee.shadow_step_count = 4
    except Exception: pass
    bpy.ops.render.render(write_still=True)
    print('RENDERED', out)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
    samples = next((int(a.split('=')[1]) for a in argv if a.startswith('samples=')), 16)
    os.makedirs(EXPORTS, exist_ok=True); os.makedirs(RENDERS, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats = {}
    if 'export' in argv:
        names = [f'{k}_v{i}' for k in ('round', 'autumn', 'birch') for i in range(5)] + ['spruce', 'spruce_b']
        for v in names:
            ob = build(v)
            p = os.path.join(EXPORTS, f'tree_v2_{v}.glb'); export(ob, p)
            stats[v] = dict(tris=tris(ob), verts=len(ob.data.vertices), size_m=bbox(ob), glb_kb=round(os.path.getsize(p) / 1024))
            if '_v' in v: k_, i_ = v.rsplit('_v', 1); stats[v]['seed'] = SEEDS[k_][int(i_)]
            print('TREE', v, json.dumps(stats[v]))
            bpy.data.objects.remove(ob, do_unlink=True)
        json.dump(stats, open(os.path.join(TREES, 'stats_v2.json'), 'w'), indent=1)
    if 'bushes' in argv:
        st = {}
        for kind in ('bush_round', 'bush_flower'):
            for i in range(3):
                ob = build_bush(kind, i)
                p = os.path.join(EXPORTS, f'{kind}_v{i}.glb'); export(ob, p)
                st[f'{kind}_v{i}'] = dict(seed=BUSH_SEEDS[kind][i], tris=tris(ob), size_m=bbox(ob))
                bpy.data.objects.remove(ob, do_unlink=True)
        json.dump(st, open(os.path.join(TREES, 'stats_bushes.json'), 'w'), indent=1)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ground_and_light(samples)
        for k, kind in enumerate(('bush_round', 'bush_flower')):
            for i in range(3):
                o = build_bush(kind, i); o.location = ((k * 3 + i - 2.5) * 2.4, 0, 0); o.rotation_euler = (0, 0, 0.6)
        old = C.bush_round(); old.location = (-9.5, 2.5, 0)
        old2 = C.bush_flower(); old2.location = (9.5, 2.5, 0)
        render(os.path.join(RENDERS, 'lineup-bushes.png'), (0.0, -13.0, 2.2), (0.0, 0.0, 0.4), 24, samples, res=(2000, 640))
    if 'lineup' in argv:
        # one row per type: the 5 variants side by side (labels: seed + tris, in the viewer page)
        for k in ('round', 'autumn', 'birch'):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            ground_and_light(samples)
            obs = []
            for i in range(5):
                o = build(f'{k}_v{i}'); o.location = ((i - 2) * 6.2, 0, 0); o.rotation_euler = (0, 0, 0.5); obs.append(o)
            render(os.path.join(RENDERS, f'lineup-{k}.png'), (0.0, -38.0, 4.0), (0.0, 0.0, 3.2), 34, samples, res=(2000, 640))
    if 'closeup' in argv or 'compare' in argv:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ground_and_light(samples)
        if 'compare' in argv:
            old = C.tree_round(); old.location = (-3.6, 0.5, 0); old.rotation_euler = (0, 0, 0.4)
            new = build('round'); new.location = (3.2, 0.5, 0); new.rotation_euler = (0, 0, 0.4)
            golfer((0.0, -2.2, 0), 200)
            render(os.path.join(RENDERS, 'v2-compare-round.png'), (0.0, -15.5, 2.2), (0.0, 1.0, 3.0), 32, samples)
            for o in (old, new): bpy.data.objects.remove(o, do_unlink=True)
        if 'closeup' in argv:
            a = build('round'); a.location = (-3.4, 0.6, 0); a.rotation_euler = (0, 0, 0.4)
            b = build('autumn'); b.location = (3.0, 1.6, 0); b.rotation_euler = (0, 0, 2.0)
            render(os.path.join(RENDERS, 'v2-closeup.png'), (0.0, -13.0, 1.9), (0.0, 1.0, 3.3), 30, samples)
            # looking up into the crown from close underneath: underside + gaps check
            render(os.path.join(RENDERS, 'v2-underside.png'), (-1.2, -3.2, 1.5), (-3.4, 0.6, 4.0), 22, samples)
    if 'spruce' in argv:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ground_and_light(samples)
        old = C.tree_pine(); old.location = (-3.4, 0.5, 0); old.rotation_euler = (0, 0, 0.9)
        new = build('spruce'); new.location = (3.2, 0.5, 0); new.rotation_euler = (0, 0, 0.9)
        golfer((0.0, -2.2, 0), 200)
        render(os.path.join(RENDERS, 'spruce-compare.png'), (0.0, -15.5, 2.2), (0.0, 1.0, 3.2), 32, samples)
        # edge of the crown, framed like the reference photo (sprays against the sky)
        render(os.path.join(RENDERS, 'spruce-edge.png'), (5.6, -2.4, 3.1), (4.4, 0.6, 3.4), 40, samples, res=(1200, 1000))
        # golfer height, side-on, 7 m away: is the core hidden?
        render(os.path.join(RENDERS, 'spruce-side-golfer.png'), (3.2, -6.5, 1.6), (3.2, 0.5, 2.6), 30, samples)
        for o in (old, new): bpy.data.objects.remove(o, do_unlink=True)
        pass   # (single-spray close-up render retired with the spray-built spruce)
    if 'bark' in argv:
        # trunks only (crowns left off so the bark is visible): broadleaf, spruce, birch, and a second broadleaf seed
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ground_and_light(samples)
        for v, x, seed in (('round', -2.1, 4), ('spruce', -0.7, 11), ('autumn', 0.7, 7), ('round_b', 2.1, 21)):
            rng = random.Random(seed)
            if v == 'spruce': P = dict(SPRUCE[v]); o = spruce_trunk(P, rng)
            else: P = dict(VARIANTS[v]); o, _, _ = trunk(P, rng)
            facet_normals(o); _trunk_colour(o, P, rng); o.location = (x, 0, 0)
            if P['trunk'] == 'birch':
                birch_uvs(o, P['height'], set(range(len(o.data.polygons))))
                o.data.materials.append(birch_material(bpy.data.images.get('birch_bark') or birch_bark_image()))
            else: o.data.materials.append(vcol_material())
        render(os.path.join(RENDERS, 'bark-closeup.png'), (0.0, -5.2, 1.4), (0.0, 0.0, 1.3), 32, samples)
