# Landmark oak (POC poc/oak), built entirely from this script, no add-ons. Blender 4.4.
# Uses tree_v2.py's pieces (bark tube, puff blobs, leaf card, Geometry Nodes leaf scatter, bark colours) so it
# matches the round trees: same leaf card at the same size, same greens, bright tops / dark undersides, same bark.
#
#   trunk : thick, gently twisted, 5 root buttresses at the foot; splits at ~36% of the height into 5 gnarled
#           limbs that bend outward and fork 1-2 times toward the canopy edges
#   canopy: 4 flat-ish shelves at different heights; each shelf is a wide flattened cluster of puffs whose edge
#           puffs hang lower (drooping edges). Shelves don't fully overlap, so limbs and sky show through
#   parts : exported as separate meshes (oak_trunk, oak_shelf0..3), each with its own material, so the game can fade
#           just the shelf that blocks the camera's view of the golfer
#   colliders: the same numbers the meshes are built from are written to exports/tree_oak_colliders.json (trunk and
#           limb capsules, one flattened ellipsoid per shelf); the game's tree-collider template copies them
#
# Run:  Blender -b -P oak.py -- [export] [render] [samples=16]
import bpy, bmesh, os, sys, math, random, json
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tree_v2 as T
C = T.C

TREES = T.TREES; GAME = T.GAME; EXPORTS = T.EXPORTS; RENDERS = T.RENDERS
KIT = os.path.join(GAME, 'core', 'art', 'assets', 'kit')

SEED = 1907
H = 12.0              # target height (top of the leaves)
FORK = 4.35           # where the trunk splits (36%)
GRAD = ('#336B58', '#4A9258', '#B2CC55')   # the round trees' greens (bottom -> middle -> top)

# ───────── shelves ─────────
# centre (x, y, z), half extents (ex, ey), thickness of the puffs (rz), number of ring puffs, droop (m the ring puffs
# hang below the centre), puff size. +X is the long side (reaches ~2 m further than -X).
SHELVES = [
    # round 3: a clump hierarchy (a few big masses + smaller fill clumps, not a ring of equal puffs), a wider lopsided
    # spread (the long side reaches ~10 m out, the short side ~7.5 m), and the two low shelves sit out toward their
    # edges, so the middle above the fork stays open and the main limbs show through windows of sky.
    # big: [(u, v, size)] in the shelf's ellipse (u = x / ex, v = y / ey), size x rxy; fill: smaller clumps between them
    dict(c=(5.3, -0.3, 6.45), ex=4.5, ey=2.9, rz=1.15, droop=0.85, rxy=1.6, fill=6, hang=2,
         big=[(-0.18, 0.12, 1.22), (0.55, -0.2, 1.0), (0.2, 0.55, 0.72)]),                       # low, the long side
    dict(c=(-4.1, -1.0, 7.15), ex=3.3, ey=2.8, rz=1.1, droop=0.8, rxy=1.5, fill=5, hang=1,
         big=[(0.1, -0.1, 1.15), (-0.55, 0.3, 0.8)]),                                              # low-mid, short side
    dict(c=(-0.5, 3.3, 8.55), ex=3.0, ey=2.2, rz=1.05, droop=0.7, rxy=1.45, fill=3, hang=1,
         big=[(0.0, 0.15, 1.05)]),                                                                 # mid, the back (small)
    dict(c=(1.1, -0.8, 10.05), ex=4.4, ey=3.1, rz=1.1, droop=0.9, rxy=1.6, fill=6, hang=2,
         big=[(-0.35, 0.05, 1.2), (0.42, -0.1, 1.08), (0.0, 0.6, 0.7)]),                            # top
]

def shelf_puffs(S, rng):
    """[(centre, radii)] for one shelf: a few big rounded masses (domed: a crown puff sits on each), smaller fill
    clumps between and round them that hang lower toward the shelf edge (the drooping edge), and a couple of small
    clumps under the shelf so the underside is not a flat lid."""
    cx, cy, cz = S['c']; ex, ey = S['ex'], S['ey']; out = []
    k = 1.12
    for (u, v, sz) in S['big']:
        r = S['rxy'] * sz * 1.12
        p = Vector((cx + u * ex, cy + v * ey, cz + 0.1 * sz))
        out.append((p, Vector((r * 1.08, r * rng.uniform(0.92, 1.02), S['rz'] * sz * 1.08)) * k))
        out.append((p + Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), S['rz'] * sz * 0.55)),
                    Vector((r * 0.72, r * 0.66, S['rz'] * sz * 0.62)) * k))                    # its domed top
    a0 = rng.uniform(0, 6.28)
    for j in range(S['fill']):
        a = a0 + 2 * math.pi * j / S['fill'] + rng.uniform(-0.35, 0.35)
        d = rng.uniform(0.6, 0.85)
        p = Vector((cx + math.cos(a) * ex * d, cy + math.sin(a) * ey * d, cz - S['droop'] * d * rng.uniform(0.7, 1.0)))
        r = S['rxy'] * rng.uniform(0.55, 0.78)
        out.append((p, Vector((r, r * rng.uniform(0.85, 1.0), S['rz'] * rng.uniform(0.6, 0.78))) * k))
    a1 = rng.uniform(0, 6.28)
    for j in range(S['hang']):
        a = a1 + 2 * math.pi * j / S['hang'] + rng.uniform(-0.4, 0.4)
        d = rng.uniform(0.25, 0.5)
        p = Vector((cx + math.cos(a) * ex * d, cy + math.sin(a) * ey * d, cz - S['droop'] - S['rz'] * rng.uniform(0.2, 0.32)))
        r = S['rxy'] * rng.uniform(0.48, 0.6)
        out.append((p, Vector((r, r * rng.uniform(0.85, 1.0), r * rng.uniform(0.72, 0.86))) * k))
    return out

# ───────── trunk with root buttresses ─────────
TRUNK_TOP = FORK + 0.1
def trunk_axis(z):
    """Centre of the trunk at height z: a gentle S-curve lean toward the long side."""
    h = max(0.0, z) / TRUNK_TOP
    return Vector((0.42 * h ** 1.6 - 0.12 * math.sin(h * math.pi), 0.16 * math.sin(h * 2.6 + 0.4) - 0.06, z))

def trunk_radius(z):
    h = max(0.0, z) / TRUNK_TOP
    return (0.72 * (1 - h) + 0.56 * h + 0.06 * max(0.0, 1 - h * 3) ** 2) * (1 - 0.35 * max(0.0, (z - FORK + 0.4) / 0.5) ** 2)

def trunk_mesh(bm, rng):
    """21-sided tapered trunk, gently twisted, with 5 root buttresses flaring at the foot. Same bark plates as
    tree_v2._tube (every third vertex round the ring is a furrow, 'groove' layer for the colours)."""
    gl = bm.verts.layers.float.get('groove') or bm.verts.layers.float.new('groove')
    sides = 21; rings = []
    nr = 14
    roots = [math.radians(a) for a in (8, 80, 148, 215, 288)]
    off = Vector((rng.uniform(0, 40), rng.uniform(0, 40), rng.uniform(0, 40)))
    for i in range(nr + 1):
        t = i / nr
        z = -0.35 + t ** 1.35 * (TRUNK_TOP + 0.35)   # rings closer together at the foot (the buttresses need them)
        h = max(0.0, z) / TRUNK_TOP
        p = trunk_axis(z)
        R = trunk_radius(z)
        flare = max(0.0, 1 - (z + 0.1) / 1.5) ** 2.1      # 1 at the ground .. 0 at 1.4 m
        tw = 0.5 * h                                        # gentle twist (radians over the trunk)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + tw + 0.05 * i
            lob = sum(max(0.0, math.cos(a - ra - tw * 0.6)) ** 7 for ra in roots)
            g = (0.0 if (k + i // 3) % 3 == 2 else rng.uniform(0.85, 1.0))
            rr = R * (1 + 1.2 * flare * lob + 0.2 * flare + 0.1 * (g - 0.7) * 1.6
                      + 0.08 * noise.noise(Vector((math.cos(a), math.sin(a), z * 0.7)) * 1.6 + off))
            v = bm.verts.new(p + Vector((math.cos(a), math.sin(a), 0)) * rr); v[gl] = 1.0 - g
            ring.append(v)
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    bm.faces.new(rings[-1])
    return roots

# ───────── limbs ─────────
def curve_pts(ctrl, n):
    """Catmull-Rom through the control points, n segments."""
    P = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out = []
    segs = len(ctrl) - 1
    for i in range(n + 1):
        u = i / n * segs; k = min(int(u), segs - 1); t = u - k
        p0, p1, p2, p3 = P[k], P[k + 1], P[k + 2], P[k + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out

def gnarl(pts, rng, wob):
    """Crooked: small sideways kinks along the limb (not at the ends)."""
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        out.append(pts[i] + Vector((rng.uniform(-wob, wob), rng.uniform(-wob, wob), rng.uniform(-wob, wob) * 0.5)))
    out.append(pts[-1])
    return out

def tube(bm, path, r0, r1, sides, rng, k=0.85):
    # k > 1: the limb stays thick for its first part and narrows toward the tip (round 2: k 1.6 on the limbs)
    radii = [r0 + (r1 - r0) * (i / (len(path) - 1)) ** k for i in range(len(path))]
    T._tube(bm, path, radii, sides, rng, ridge=0.1, twist=0.04, nz=0.05)
    return radii

def limb_ctrl(base, az, out1, z1, end_d, end_z, rise=0.0):
    """Control points of one main limb: from inside the trunk below the fork, out and up at ~40 degrees, then
    bending flatter toward the shelf (oak limbs reach out more than up)."""
    d = Vector((math.cos(az), math.sin(az), 0))
    side = Vector((-d.y, d.x, 0))
    return [base,
            base + d * 0.25 + Vector((0, 0, 0.7)),
            base + d * out1 + Vector((0, 0, z1)) + side * 0.25,
            base + d * (out1 + (end_d - out1) * 0.55) + Vector((0, 0, z1 + (end_z - z1) * 0.75 + rise)) - side * 0.2,
            base + d * end_d + Vector((0, 0, end_z))]

def limbs(bm, rng):
    """5 limbs from the fork to the shelves; each forks once or twice toward its shelf's edge.
    Returns the capsule list [(a, b, r)] for the colliders (the thick parts of the main limbs)."""
    caps = []
    top = trunk_axis(FORK - 0.55)
    # (shelf, azimuth deg, out at the bend, height at the bend, how far out the limb ends, end height above the
    #  fork base, base radius, forks [(at, azimuth offset deg, length factor, rise)])
    plan = [
        (0, -4, 1.6, 1.35, 5.6, 1.6, 0.44, [(0.55, 38, 0.8, 0.2), (0.75, -42, 0.75, 0.1)]),
        (0, -62, 1.1, 1.6, 3.6, 1.75, 0.36, [(0.6, -35, 0.85, 0.15)]),
        (1, 196, 1.3, 1.6, 4.2, 2.35, 0.42, [(0.55, 40, 0.8, 0.2), (0.75, -38, 0.7, 0.1)]),
        (2, 98, 1.05, 2.0, 3.1, 3.35, 0.38, [(0.6, -40, 0.8, 0.25)]),
        (3, 28, 0.75, 2.6, 1.6, 5.2, 0.37, [(0.5, 120, 1.6, 0.6), (0.7, -100, 1.5, 0.4)]),
    ]
    for li, (si, az, o1, z1, ed, ez, rb, forks) in enumerate(plan):
        a = math.radians(az + rng.uniform(-6, 6))
        ctrl = limb_ctrl(top, a, o1, z1, ed, ez)
        path = gnarl(curve_pts(ctrl, 9), rng, 0.09)
        radii = tube(bm, path, rb, rb * 0.38, 10, rng, k=1.5)
        # collider: the limb out to ~2/3 as two capsules (a little slimmer than drawn; the rest is in the leaves)
        caps.append((path[2], path[4], radii[3] * 0.92)); caps.append((path[4], path[6], radii[5] * 0.92))
        for (at, da, lf, rise) in forks:
            i0 = int(round(at * 9)); b0 = path[i0]; rr = radii[i0] * 0.78
            a2 = a + math.radians(da + rng.uniform(-8, 8))
            L = (ed - o1) * lf + 1.0
            d2 = Vector((math.cos(a2), math.sin(a2), 0))
            c2 = [b0, b0 + d2 * L * 0.35 + Vector((0, 0, 0.35 + rise)), b0 + d2 * L * 0.7 + Vector((0, 0, 0.45 + rise)),
                  b0 + d2 * L + Vector((0, 0, 0.25 + rise))]
            p2 = gnarl(curve_pts(c2, 6), rng, 0.08)
            r2 = tube(bm, p2, rr, 0.07, 8, rng, k=1.4)
            # one twig off the end, up into the leaves
            t0 = p2[4]; a3 = a2 + rng.choice((-1, 1)) * rng.uniform(0.5, 1.0)
            t3 = t0 + Vector((math.cos(a3), math.sin(a3), 0.6)) * rng.uniform(0.8, 1.1)
            tube(bm, [t0, t0.lerp(t3, 0.5) + Vector((0, 0, 0.08)), t3], r2[4] * 0.8, 0.03, 5, rng)
        # past the bend the limb carries on as a thinner branch up into its shelf
        e = path[-1]; sc = Vector(SHELVES[si]['c'])
        tip = e.lerp(Vector((sc.x, sc.y, e.z)), 0.5) + Vector((0, 0, 0.75))
        tube(bm, [e, e.lerp(tip, 0.5) + Vector((0, 0, 0.12)), tip], radii[-1], 0.05, 6, rng, k=0.9)
    # the trunk itself for the colliders: the root flare and the bole
    b = trunk_axis(0.0)
    caps.insert(0, (trunk_axis(-0.3), trunk_axis(0.35), 0.98))
    caps.insert(1, (trunk_axis(0.35), trunk_axis(FORK - 0.3), 0.62))
    return caps

def build_trunk(rng):
    bm = bmesh.new()
    roots = trunk_mesh(bm, rng)
    caps = limbs(bm, rng)
    top = trunk_axis(FORK)
    me = bpy.data.meshes.new('oak_trunk'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('oak_trunk', me); bpy.context.scene.collection.objects.link(ob)
    return ob, top, caps

# ───────── a shelf: puff blob + leaf cards ─────────
def shelf_blob(cl, rng, ratio=0.5):
    """tree_v2.clump_blob at a lower resolution (icosphere subdivision 2): the blob is only the filler under the
    leaves, and there are ~30 puffs on this tree."""
    bm = bmesh.new()
    for i, (c, r) in enumerate(cl):
        tmp = bmesh.new(); bmesh.ops.create_icosphere(tmp, subdivisions=2, radius=1.0)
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
    dead = [f for f in bm.faces if any(j != f.material_index and T.clump_d(f.calc_center_median(), c, r) < 0.97 for j, (c, r) in enumerate(cl))]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    me = bpy.data.meshes.new('blob'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('blob', me); bpy.context.scene.collection.objects.link(ob)
    if ratio < 1:
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = ratio
        with bpy.context.temp_override(object=ob, active_object=ob): bpy.ops.object.modifier_apply(modifier='d')
    for p in me.polygons: p.use_smooth = True
    return ob

def shelf_shading(ob, S, cl, part, zlo, zhi):
    """Like tree_v2.clump_shading, for a shelf: the normal blends the owning puff's normal with the whole shelf's
    flattened ellipsoid (so each shelf lights as one wide shape with a bright top); the colour mixes the height
    within the shelf (each shelf has its own bright top and dark underside) with the height in the whole tree."""
    me = ob.data
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    rnd = me.attributes['leaf_rand'].data if part == 'leaves' else None
    sc = Vector(S['c']); srad = Vector((S['ex'] + 1.2, S['ey'] + 1.2, S['rz'] * 1.9))
    s0, s1 = sc.z - S['droop'] - S['rz'] * 1.1, sc.z + S['rz'] * 1.2
    norms = []; cache = {}
    dark = tuple(x * 0.5 for x in T.lin(GRAD[0]))   # (round trees: 0.32) the oak shows far more underside: a touch lifted
    for li, lp in enumerate(me.loops):
        vi = lp.vertex_index
        if vi not in cache:
            v = me.vertices[vi].co
            key = (sum((me.vertices[j].co for j in range((vi // 8) * 8, (vi // 8) * 8 + 8)), Vector()) / 8) if part == 'leaves' else v
            i, d1, d2 = T.owner(key, cl)
            n = (T.clump_n(v, *cl[i]) * 0.6 + T.clump_n(v, sc, srad) * 0.4).normalized()
            hl = (v.z - s0) / max(1e-3, s1 - s0); hg = (v.z - zlo) / max(1e-3, zhi - zlo)
            c = T.grad3(GRAD, min(1.0, 0.8 * hl + 0.3 * hg))
            # round 2 (owner: too dark and heavy): each shelf's top faces get the round trees' bright top colour
            up = max(0.0, min(1.0, (n.z - 0.3) / 0.6))
            c = T.mix(c, T.lin(GRAD[2]), up * 0.5)
            under = max(0.0, min(1.0, (0.25 - n.z) / 1.0))
            c = T.mix(c, dark, under ** 1.2 * 0.5)
            crease = max(0.0, min(1.0, 1 - (d2 - 1.0) / 0.3))
            k = (1 - 0.38 * crease) * (0.97 + 0.06 * rnd[vi].value if rnd else 0.85)
            cache[vi] = (tuple(x * k for x in c), tuple(n))
        c, n = cache[vi]
        vals[li * 4:li * 4 + 4] = (*c, 1); norms.append(n)
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr
    return norms

def trim_other(lv, others, buried=0.92):
    """Drop leaves (8 verts each) whose centre is buried inside a puff of ANOTHER shelf (where shelves overlap)."""
    if not others: return
    me = lv.data; nv = 8; bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    kill = []
    for li in range(len(bm.verts) // nv):
        vs = bm.verts[li * nv:(li + 1) * nv]
        cen = sum((v.co for v in vs), Vector()) / nv
        if any(T.clump_d(cen, c, r) < buried for c, r in others): kill.extend(vs)
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(me); bm.free()

def build_shelf(si, S, rng, leaf, zlo, zhi, spacing, cl, others):
    bl = shelf_blob(cl, rng)
    me = bpy.data.meshes.new('leaves'); lv = bpy.data.objects.new('leaves', me)
    bpy.context.scene.collection.objects.link(lv)
    gn = lv.modifiers.new('scatter', 'NODES'); gn.node_group = T.scatter_group(bl, leaf, SEED + si * 13, spacing=spacing)
    with bpy.context.temp_override(object=lv, active_object=lv): bpy.ops.object.modifier_apply(modifier='scatter')
    trim_other(lv, others)
    nleaf = T.trim_leaves(lv, cl)
    norms = shelf_shading(bl, S, cl, 'blob', zlo, zhi) + shelf_shading(lv, S, cl, 'leaves', zlo, zhi)
    bpy.ops.object.select_all(action='DESELECT')
    bl.select_set(True); lv.select_set(True); bpy.context.view_layer.objects.active = bl
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = f'oak_shelf{si}'; ob.data.name = ob.name
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.normals_split_custom_set(norms)
    ob.data.materials.clear(); ob.data.materials.append(T.vcol_material(f'oak_smooth_s{si}'))
    if 'leaf_rand' in ob.data.attributes: ob.data.attributes.remove(ob.data.attributes['leaf_rand'])
    # the shelf's collider: a flattened ellipsoid round its puffs (a little inside the leaf tips)
    lo = Vector((min(c.x - r.x for c, r in cl), min(c.y - r.y for c, r in cl), min(c.z - r.z for c, r in cl)))
    hi = Vector((max(c.x + r.x for c, r in cl), max(c.y + r.y for c, r in cl), max(c.z + r.z for c, r in cl)))
    zone = dict(c=[round(x, 2) for x in (lo + hi) / 2], r=[round(x * 0.5 * 0.92, 2) for x in (hi - lo)])
    return ob, nleaf, cl, zone

def build(spacing=0.24):
    rng = random.Random(SEED)
    tr, top, caps = build_trunk(rng)
    P = dict(trunk='bark', height=H)
    T.facet_normals(tr)
    me = tr.data
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); vals = [0.0] * (len(me.loops) * 4)
    T.bark_colours(me, P, random.Random(SEED + 1), vals)
    vals = [x * 1.1 if (i % 4) != 3 else x for i, x in enumerate(vals)]   # a touch lighter than the round trees' bark
    attr.data.foreach_set('color', vals); me.color_attributes.active_color = attr
    tr.data.materials.append(T.vcol_material('oak_smooth_trunk'))
    if 'groove' in tr.data.attributes: tr.data.attributes.remove(tr.data.attributes['groove'])
    leaf = T.leaf_mesh()      # the round trees' leaf card, same size
    zlo = min(S['c'][2] - S['droop'] - S['rz'] * 1.2 for S in SHELVES); zhi = max(S['c'][2] + S['rz'] * 1.25 for S in SHELVES)
    shelves, zones, leaves = [], [], 0
    cls = [shelf_puffs(S, rng) for S in SHELVES]
    for si, S in enumerate(SHELVES):
        others = [p for j, c in enumerate(cls) if j != si for p in c]
        ob, nl, cl, zone = build_shelf(si, S, rng, leaf, zlo, zhi, spacing, cls[si], others)
        shelves.append(ob); zones.append(zone); leaves += nl
    bpy.data.objects.remove(leaf, do_unlink=True)
    cols = dict(capsules=[dict(a=[round(x, 2) for x in a], b=[round(x, 2) for x in b], r=round(r, 2)) for a, b, r in caps], canopy=zones)
    return tr, shelves, cols, leaves

def tris(obs): return sum(T.tris(o) for o in obs)

def bbox(obs):
    vs = [o.matrix_world @ v.co for o in obs for v in o.data.vertices]
    lo = [min(v[i] for v in vs) for i in range(3)]; hi = [max(v[i] for v in vs) for i in range(3)]
    return lo, hi

def export(obs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_normals=True, export_vertex_color='MATERIAL', export_materials='EXPORT')

def trunk_clearance(tr, shelves):
    """Lowest limb / leaf height out from the trunk (can a golfer walk under?): lowest vertex of the canopy parts and of
    the limbs more than 1.6 m from the trunk axis."""
    low_leaf = min((o.matrix_world @ v.co).z for o in shelves for v in o.data.vertices)
    low_limb = min(((o.matrix_world @ v.co).z for o in (tr,) for v in o.data.vertices if math.hypot(v.co.x, v.co.y) > 1.6 and v.co.z > 1.5), default=0)
    return round(low_leaf, 2), round(low_limb, 2)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
    samples = next((int(a.split('=')[1]) for a in argv if a.startswith('samples=')), 16)
    spacing = next((float(a.split('=')[1]) for a in argv if a.startswith("spacing=")), 0.24)   # round 3: 0.24 (round trees 0.21; rounds 1-2 0.28)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'export' in argv:
        tr, shelves, cols, nleaf = build(spacing)
        obs = [tr] + shelves
        lo, hi = bbox(obs)
        stats = dict(tris=tris(obs), parts={o.name: T.tris(o) for o in obs}, leaves=nleaf, verts=sum(len(o.data.vertices) for o in obs),
                     size_m=[round(hi[i] - lo[i], 2) for i in range(3)], reach=dict(x=[round(lo[0], 2), round(hi[0], 2)], y=[round(lo[1], 2), round(hi[1], 2)], top=round(hi[2], 2)),
                     clearance=trunk_clearance(tr, shelves))
        os.makedirs(EXPORTS, exist_ok=True)
        p = os.path.join(EXPORTS, 'tree_oak.glb'); export(obs, p)
        import shutil; shutil.copy(p, os.path.join(KIT, 'tree_oak.glb'))
        stats['glb_kb'] = round(os.path.getsize(p) / 1024)
        json.dump(cols, open(os.path.join(EXPORTS, 'tree_oak_colliders.json'), 'w'), indent=1)
        json.dump(stats, open(os.path.join(TREES, 'stats_oak.json'), 'w'), indent=1)
        print('OAK', json.dumps(stats))
        print('COLLIDERS', json.dumps(cols))
    if 'render' in argv:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        T.ground_and_light(samples)
        tr, shelves, cols, nleaf = build(spacing)
        obs = [tr] + shelves
        rot = 0.35
        for o in obs: o.rotation_euler = (0, 0, rot)
        rnd = T.build('round_v0'); rnd.location = (-12.5, 2.0, 0); rnd.rotation_euler = (0, 0, 0.4)
        T.golfer((-6.2, -1.0, 0), 200)
        T.render(os.path.join(RENDERS, 'oak-scale.png'), (-3.0, -44.0, 5.0), (-2.6, 0.0, 5.2), 36, samples, res=(1800, 1000))
        T.render(os.path.join(RENDERS, 'oak-side.png'), (34.0, -24.0, 4.5), (0.0, 0.0, 6.0), 40, samples, res=(1600, 1000))
        # under the canopy, golfer eye height, looking up and out through the shelves
        T.render(os.path.join(RENDERS, 'oak-under.png'), (-4.5, -6.5, 1.6), (2.5, 1.5, 6.5), 22, samples, res=(1600, 1000))
        # trunk + limbs only (shelves hidden): the branch structure
        for o in shelves: o.hide_render = True
        rnd.hide_render = True
        T.render(os.path.join(RENDERS, 'oak-limbs.png'), (0.0, -30.0, 6.0), (0.5, 0.0, 5.5), 40, samples, res=(1600, 1000))
        T.render(os.path.join(RENDERS, 'oak-roots.png'), (2.5, -6.0, 1.6), (0.0, 0.0, 1.0), 32, samples, res=(1600, 1000))
