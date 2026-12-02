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
    'round':  dict(seed=4, height=5.8, crown_w=1.15, trunk='bark', blob='#3E8A34',
                   leaves=[('#4E9A37', 0.35), ('#5AA639', 0.35), ('#66AD3B', 0.20), ('#7AB43E', 0.10)],
                   top_tint='#A5B83E', under='#2F6E2C'),
    'round_b': dict(seed=21, height=6.0, crown_w=1.2, trunk='bark', blob='#3E8A34',
                   leaves=[('#4E9A37', 0.35), ('#5AA639', 0.35), ('#66AD3B', 0.20), ('#7AB43E', 0.10)],
                   top_tint='#A5B83E', under='#2F6E2C'),
    'autumn': dict(seed=7, height=6.2, crown_w=1.0, trunk='birch', blob='#C0702C',
                   leaves=[('#E4A23C', 0.40), ('#DC9034', 0.25), ('#D07A30', 0.20), ('#EAB447', 0.15)],
                   top_tint='#F4CF5C', under='#B8642E'),
}

def lin(h): return C.lin(h)

def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))

# ───────── trunk ─────────
def _tube(bm, path, radii, sides, rng, cap_top=True):
    """Rings along a polyline (frame carried along the path so the tube never twists), smooth tube."""
    rings = []
    t0 = (path[1] - path[0]).normalized()
    ref = Vector((1, 0, 0)) if abs(t0.x) < 0.9 else Vector((0, 1, 0))
    u = (ref - t0 * ref.dot(t0)).normalized()
    for i, (p, r) in enumerate(zip(path, radii)):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = (u - t * u.dot(t)).normalized(); w = t.cross(u)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            rr = r * (1 + rng.uniform(-0.05, 0.05))
            ring.append(bm.verts.new(p + (u * math.cos(a) + w * math.sin(a)) * rr))
        rings.append(ring)
    faces = []
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            faces.append(bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k])))
    if cap_top:
        faces.append(bm.faces.new(rings[-1]))
    return faces

def trunk(P, rng):
    """Bent tapered trunk with root flare + stubby branches that end inside the crown."""
    bm = bmesh.new()
    H = P['height'] * 0.62                       # trunk top sits well inside the crown
    lean = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized()
    path, radii = [], []
    n = 8
    for i in range(n + 1):
        t = i / n
        bend = lean * (0.22 * math.sin(t * math.pi * 0.9) + 0.06 * math.sin(t * 7 + 1))
        path.append(Vector((bend.x, bend.y, -0.05 + t * H)))
        flare = 0.16 * max(0, 1 - t * 6) ** 2        # root flare at the base
        radii.append(0.27 * (1 - t) + 0.11 * t + flare)
    birch = P['trunk'] == 'birch'
    if birch: radii = [r * 0.78 for r in radii]
    _tube(bm, path, radii, 8, rng)
    tips = []
    # stubby branches: 3-4, leaving the upper trunk, angled up and out
    nb = rng.randint(3, 4)
    for j in range(nb):
        t0 = rng.uniform(0.6, 0.9)
        i0 = int(t0 * n); base = path[i0]
        ang = 2 * math.pi * j / nb + rng.uniform(-0.4, 0.4)
        d = Vector((math.cos(ang), math.sin(ang), rng.uniform(1.1, 1.6))).normalized()
        L = rng.uniform(0.8, 1.25)
        bp = [base + d * (L * k / 3) + Vector((0, 0, 0.08 * (k / 3) ** 2)) for k in range(4)]
        br = [radii[i0] * 0.55 * (1 - 0.6 * k / 3) for k in range(4)]
        _tube(bm, bp, br, 6, rng)
        tips.append(bp[-1])
    me = bpy.data.meshes.new('trunk'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('trunk', me); bpy.context.scene.collection.objects.link(ob)
    return ob, path[-1], tips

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

# ───────── one leaf ─────────
def leaf_mesh(L=0.56, W=0.36):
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
def scatter_group(blob, leaf, seed, spacing=0.165, density=150.0):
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
    Lk(rand_float(-0.95, -0.3, seed + 2), tilt.inputs[0]); Lk(flat.outputs[0], tilt.inputs[1])
    tax = N.new('FunctionNodeAxisAngleToRotation'); tax.inputs['Axis'].default_value = (1, 0, 0)
    Lk(tilt.outputs[0], tax.inputs['Angle'])
    r2 = N.new('FunctionNodeRotateRotation'); r2.rotation_space = 'LOCAL'
    Lk(r1.outputs['Rotation'], r2.inputs['Rotation']); Lk(tax.outputs['Rotation'], r2.inputs['Rotate By'])
    # sit slightly off the surface (random), so leaves layer instead of z-fighting the blob
    off = N.new('ShaderNodeVectorMath'); off.operation = 'SCALE'
    Lk(dist.outputs['Normal'], off.inputs[0]); Lk(rand_float(-0.02, 0.07, seed + 3), off.inputs['Scale'])
    setp = N.new('GeometryNodeSetPosition'); Lk(dist.outputs['Points'], setp.inputs['Geometry']); Lk(off.outputs[0], setp.inputs['Offset'])
    inst = N.new('GeometryNodeInstanceOnPoints')
    Lk(setp.outputs['Geometry'], inst.inputs['Points']); Lk(lo.outputs['Geometry'], inst.inputs['Instance'])
    Lk(r2.outputs['Rotation'], inst.inputs['Rotation'])
    Lk(rand_float(0.75, 1.3, seed + 4), inst.inputs['Scale'])
    # per-leaf random number for colouring later (instance domain -> point domain after realize)
    st = N.new('GeometryNodeStoreNamedAttribute'); st.data_type = 'FLOAT'; st.domain = 'INSTANCE'
    st.inputs['Name'].default_value = 'leaf_rand'
    Lk(inst.outputs['Instances'], st.inputs['Geometry']); Lk(rand_float(0, 1, seed + 5), st.inputs['Value'])
    real = N.new('GeometryNodeRealizeInstances'); Lk(st.outputs['Geometry'], real.inputs['Geometry'])
    Lk(real.outputs['Geometry'], out.inputs['Geometry'])
    return ng

def leaves_on(blob, leaf, seed, normal_src):
    me = bpy.data.meshes.new('leaves'); ob = bpy.data.objects.new('leaves', me)
    bpy.context.scene.collection.objects.link(ob)
    gn = ob.modifiers.new('scatter', 'NODES'); gn.node_group = scatter_group(blob, leaf, seed)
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
        base = lin(C.PAL['birch'] if P['trunk'] == 'birch' else C.PAL['bark'])
        dark = lin('#4A4038' if P['trunk'] == 'birch' else C.PAL['bark_dk'])
        for poly in me.polygons:
            mark = P['trunk'] == 'birch' and rng.random() < 0.22
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                t = 0.7 if mark else (max(0.0, 0.12 - v.z * 0.05) if P['trunk'] == 'birch' else max(0.0, 0.35 - v.z * 0.12))
                c = mix(base, dark, t)
                vals[li * 4:li * 4 + 4] = (*c, 1)
    elif part == 'blob':
        c0 = lin(P['blob']); c1 = lin(P['under'])
        for li, lp in enumerate(me.loops):
            v = me.vertices[lp.vertex_index].co
            h = (v.z - z0) / max(1e-3, z1 - z0)
            vals[li * 4:li * 4 + 4] = (*mix(c1, c0, min(1, max(0, h))), 1)
    else:   # leaves: palette pick per leaf + height gradient (lit top, shaded underside) + tip lighter than base
        rnd = me.attributes['leaf_rand'].data
        pal = P['leaves']; cum = []; s = 0
        for h, w in pal: s += w; cum.append((s, lin(h)))
        top = lin(P['top_tint']); under = lin(P['under'])
        for li, lp in enumerate(me.loops):
            vi = lp.vertex_index; v = me.vertices[vi].co
            r = rnd[vi].value
            col = next(c for k, c in cum if r * s <= k)
            h = min(1, max(0, (v.z - z0) / max(1e-3, z1 - z0)))
            # radial: leaves near the crown axis (inner/under) a touch darker
            rad = math.hypot(v.x - crown_c.x, v.y - crown_c.y)
            col = mix(col, under, max(0, 0.45 - h * 0.6) + max(0, 0.6 - rad) * 0.25)
            col = mix(col, top, max(0, h - 0.7) * 0.9 * ((r * 7.3) % 1))
            vi_in_leaf = vi % 8
            if vi_in_leaf == 0: col = mix(col, under, 0.25)
            elif vi_in_leaf == 7: col = mix(col, top, 0.12)
            vals[li * 4:li * 4 + 4] = (*col, 1)
    attr.data.foreach_set('color', vals)
    me.color_attributes.active_color = attr

def vcol_material():
    m = bpy.data.materials.get('tree_v2_smooth')
    if m: return m
    m = bpy.data.materials.new('tree_v2_smooth'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.95
    try: b.inputs['Specular IOR Level'].default_value = 0.1
    except Exception: pass
    m.use_backface_culling = False          # leaves are single planes: two-sided in glTF (doubleSided)
    return m

# ───────── build ─────────
def corner_normals(ob):
    me = ob.data
    return [tuple(cn.vector) for cn in me.corner_normals]

def build(variant='round', seed=None, name=None):
    P = dict(VARIANTS[variant]); seed = P['seed'] if seed is None else seed
    rng = random.Random(seed)
    tr, top, tips = trunk(P, rng)
    bl = blobs(P, rng, top, tips)
    src = normal_source(bl)
    lf = leaf_mesh()
    lv = leaves_on(bl, lf, seed, src)
    print('PARTS', variant, 'trunk', tris(tr), 'blob', tris(bl), 'leaves', len(lv.data.vertices) // 8, 'blob z', round(min(v.co.z for v in bl.data.vertices), 2), round(max(v.co.z for v in bl.data.vertices), 2))
    zs = [v.co.z for v in bl.data.vertices]; z0, z1 = min(zs), max(zs)
    cc = sum((v.co for v in bl.data.vertices), Vector()) / len(bl.data.vertices)
    colour(tr, P, 'trunk', rng); colour(bl, P, 'blob', rng, crown_h=(z0, z1)); colour(lv, P, 'leaves', rng, cc, (z0, z1))
    # capture each part's corner normals (leaves: the transferred custom normals), join, then set them back
    # explicitly so the join can never lose them
    parts = [tr, bl, lv]
    norms = []
    for o in parts: norms += corner_normals(o)
    for o in (src, lf): bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = tr
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name or f'tree_v2_{variant}'; ob.data.name = ob.name
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.normals_split_custom_set(norms)
    ob.data.materials.clear(); ob.data.materials.append(vcol_material())
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.data.users == 0: pass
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
        for v in ('round', 'autumn', 'round_b'):
            ob = build(v)
            p = os.path.join(EXPORTS, f'tree_v2_{v}.glb'); export(ob, p)
            stats[v] = dict(tris=tris(ob), verts=len(ob.data.vertices), size_m=bbox(ob), glb_kb=round(os.path.getsize(p) / 1024))
            print('TREE', v, json.dumps(stats[v]))
            bpy.data.objects.remove(ob, do_unlink=True)
        json.dump(stats, open(os.path.join(TREES, 'stats_v2.json'), 'w'), indent=1)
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
