# Tree look-dev: three options x three kinds (broadleaf, autumn birch, pine), all grown with the
# Sapling Tree Gen add-on (extensions.blender.org id: sapling_tree_gen) and turned into one mesh per tree.
#   build(option, kind, seed) -> bpy object, origin at the base, metres, +Z up, one mesh with N material slots.
# option 1 = richer stylized (sapling branches + faceted leaf clumps, flat palette colours)
# option 2 = semi-realistic (sapling branches + alpha leaf cards, generated bark texture)
# option 3 = realistic (dense sapling branching, many cards, 1k bark + normal maps, colour variation)
import bpy, bmesh, os, sys, math, random, ast
import addon_utils
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.normpath(os.path.join(HERE, '..', '..', 'scripts')))   # look-dev/scripts: common.py
import common as C

TEX = os.path.normpath(os.path.join(HERE, '..', 'textures'))
SAPLING = 'bl_ext.blender_org.sapling_tree_gen'

def ensure_sapling():
    addon_utils.enable(SAPLING, default_set=True)
    ok = addon_utils.check(SAPLING)[1]
    if not ok: raise RuntimeError('Sapling Tree Gen did not load')
    return ok

def preset(name):
    p = os.path.join(os.path.dirname(sys.modules[SAPLING].__file__), 'presets', name + '.py')
    txt = open(p).read()
    return ast.literal_eval(txt[txt.index('{'):])

# ───────── sapling parameters per option / kind ─────────
def params(option, kind, seed):
    if kind == 'round':
        p = preset('small_maple')
        p.update(scale=6.2, scaleV=0.6, baseSize=0.32, shape='7', attractUp=(-0.3, -0.4, 0.0, 0.0))
    elif kind == 'autumn':
        p = preset('white_birch')
        p.update(scale=7.0, scaleV=0.8, baseSize=0.42, baseSplits=1)
    else:  # pine
        p = preset('small_pine')
        p.update(scale=7.0, scaleV=0.6, baseSize=0.08)
    p['seed'] = seed
    p['leafShape'] = 'rect'; p['showLeaves'] = True; p['bevel'] = True
    p['useArm'] = False; p['armAnim'] = False; p['leafAnim'] = False; p['previewArm'] = False; p['makeMesh'] = False
    if option == 4:
        p.update(levels=2, bevelRes=1, resU=1, curveRes=(6, 3, 2, 1), leaves=6, leafScaleX=1.0)
        if kind == 'round': p.update(branches=(0, 24, 8, 0), ratio=0.03)
        if kind == 'autumn': p.update(branches=(0, 20, 8, 0), ratio=0.026)
        if kind == 'pine': p.update(branches=(0, 38, 4, 0), leaves=0, showLeaves=False, ratio=0.045)
        return p
    if option == 1:
        # chunky: a trunk and a couple of levels of main branches, cross sections of 4 sides
        p.update(levels=2 if kind != 'pine' else 2, bevelRes=0, resU=1, curveRes=(4, 3, 2, 1), leaves=6, leafScaleX=1.0)
        if kind == 'round': p['branches'] = (0, 26, 8, 0)
        if kind == 'autumn': p['branches'] = (0, 22, 8, 0)
        if kind == 'pine': p.update(branches=(0, 24, 4, 0), leaves=4)
    elif option == 2:
        p.update(levels=3, bevelRes=1, resU=2, curveRes=(6, 4, 2, 1), leafScaleX=1.0)
        if kind == 'round': p.update(branches=(0, 44, 10, 0), leaves=26, leafScale=0.72, leafScaleV=0.25)
        if kind == 'autumn': p.update(branches=(0, 36, 12, 6), leaves=18, leafScale=0.62, leafScaleV=0.25)
        if kind == 'pine': p.update(branches=(0, 36, 6, 0), leaves=40, leafScale=0.55, leafScaleX=0.5, horzLeaves=True)
    else:
        p.update(levels=3, bevelRes=1, resU=3, curveRes=(10, 6, 3, 2), leafScaleX=1.0)
        if kind == 'round': p.update(branches=(0, 70, 16, 0), leaves=26, leafScale=0.38, leafScaleV=0.3)
        if kind == 'autumn': p.update(levels=4, branches=(0, 50, 16, 8), leaves=12, leafScale=0.34, leafScaleV=0.3)
        if kind == 'pine': p.update(branches=(0, 60, 10, 0), leaves=110, leafScale=0.42, leafScaleX=0.5, horzLeaves=True)
    return p

def grow(p):
    """Run Sapling and return (branch mesh object, leaves mesh object or None), both with transforms applied."""
    before = set(bpy.data.objects)
    bpy.ops.curve.tree_add(do_update=True, **p)
    new = [o for o in bpy.data.objects if o not in before]
    tree = next(o for o in new if o.type == 'CURVE' and o.name.startswith('tree'))
    leaves = next((o for o in new if o.type == 'MESH' and o.name.startswith('leaves')), None)
    for o in new:
        if o not in (tree, leaves): bpy.data.objects.remove(o, do_unlink=True)
    global LAST_SPLINES
    mw = tree.matrix_world
    LAST_SPLINES = [[mw @ bp.co for bp in sp.bezier_points] for sp in tree.data.splines]
    LAST_SPLINES = [(pts, [bp.radius for bp in sp.bezier_points]) for pts, sp in zip(LAST_SPLINES, tree.data.splines)]
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = tree; tree.select_set(True)
    bpy.ops.object.convert(target='MESH')
    tree = bpy.context.view_layer.objects.active
    for o in (tree, leaves):
        if o is None: continue
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        o.data.transform(o.matrix_world); o.matrix_world = Matrix()
    return tree, leaves

def bark_uvs(ob, tile_m=1.0):
    """Sapling's curve UVs run 0..1 along each branch (U) and around it (V). Re-map them to (around, metres along / tile)
    so the bark texture keeps its size on long and short branches alike."""
    me = ob.data; uv = me.uv_layers[0]
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    ul = bm.loops.layers.uv[0]
    # connected components = one per spline
    seen = set()
    for f0 in bm.faces:
        if f0.index in seen: continue
        comp = []; stack = [f0]; seen.add(f0.index)
        while stack:
            f = stack.pop(); comp.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in seen: seen.add(g.index); stack.append(g)
        rings = {}
        for f in comp:
            for l in f.loops:
                u = round(l[ul].uv.x, 4); rings.setdefault(u, []).append(l.vert.co)
        us = sorted(rings)
        cen = [sum(rings[u], Vector()) / len(rings[u]) for u in us]
        rad = [sum((v - c).length for v in rings[u]) / len(rings[u]) for u, c in zip(us, cen)]
        acc = [0.0]
        for i in range(1, len(us)): acc.append(acc[-1] + (cen[i] - cen[i - 1]).length)
        r0 = max(rad[0], 0.01)
        around_rep = max(1, round(2 * math.pi * r0 / tile_m * 2))      # wrap the texture 1..n times round thick trunks
        lut = dict(zip(us, acc))
        for f in comp:
            for l in f.loops:
                u, v = l[ul].uv.x, l[ul].uv.y
                along = lut[round(u, 4)]
                l[ul].uv = (v * around_rep, along / tile_m)
    bm.to_mesh(me); bm.free()

# ───────── materials ─────────
_M = {}
def tex_mat(name, img, normal=None, rough=0.85, alpha=False, vcol=False, nstrength=1.0, double=False):
    if name in _M: return _M[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    ti = nt.nodes.new('ShaderNodeTexImage'); ti.image = bpy.data.images.load(os.path.join(TEX, img), check_existing=True)
    col = ti.outputs['Color']
    if vcol:
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
        nt.links.new(col, mul.inputs['A']); nt.links.new(vc.outputs['Color'], mul.inputs['B']); col = mul.outputs['Result']
    nt.links.new(col, b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    try: b.inputs['Specular IOR Level'].default_value = 0.3
    except Exception: pass
    if alpha:
        # alpha clip, written the way the glTF exporter recognises as MASK (Math: Round on the alpha)
        rnd = nt.nodes.new('ShaderNodeMath'); rnd.operation = 'ROUND'
        nt.links.new(ti.outputs['Alpha'], rnd.inputs[0]); nt.links.new(rnd.outputs['Value'], b.inputs['Alpha'])
        try: m.surface_render_method = 'DITHERED'
        except Exception: pass
        m.use_backface_culling = False
        try: m.use_transparent_shadow = True
        except Exception: pass
    m.use_backface_culling = not (double or alpha)
    if normal:
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = bpy.data.images.load(os.path.join(TEX, normal), check_existing=True)
        tn.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstrength
        nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    _M[name] = m
    return m

def _srgb(h): return C.srgb(h)

# leaf tints (sRGB, multiplied over the near-white card textures)
TINTS = {
    'round':  ['#5DA83A', '#3E8A34', '#76B23E', '#4C9A36', '#A5B83E'],
    'autumn': ['#E4A23C', '#E8B444', '#CC6A2E', '#D98A34', '#C9A23A'],
    'pine':   ['#2F6E3A', '#3F8540', '#2A6334', '#4A8A44'],
}
TINTS_REAL = {
    'round':  ['#5F9433', '#4C8030', '#6FA03B', '#7FA642', '#578A2F', '#8CAA45'],
    'autumn': ['#E8A436', '#D7892C', '#C86A28', '#EEC04A', '#B57A30', '#DDAA40'],
    'pine':   ['#34612F', '#3E6E36', '#4A7A3C', '#2E5629'],
}

def _mix(a, b, t): return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))

# ───────── build ─────────
def build(option, kind, seed=1, name=None):
    ensure_sapling()
    rng = random.Random(seed * 31 + option * 7 + len(kind))
    p = params(option, kind, seed)
    trunk, leaves = grow(p)
    name = name or f'tree{option}_{kind}'
    bark_key = 'birch' if kind == 'autumn' else ('bark_dk' if kind == 'pine' else 'bark')

    if option == 4:
        ob = _painterly(kind, trunk, leaves, name, rng, seed)
    elif option == 1:
        # ── richer stylized: flat-shaded branches + a few dozen faceted clumps where Sapling put its leaves
        for poly in trunk.data.polygons: poly.use_smooth = False
        trunk.data.materials.clear(); trunk.data.materials.append(C.mat(bark_key))
        pts = []
        if leaves:
            pts = [leaves.matrix_world @ poly.center for poly in leaves.data.polygons]
            bpy.data.objects.remove(leaves, do_unlink=True)
        n_target = {'round': 34, 'autumn': 30, 'pine': 30}[kind]
        chosen = _spread(pts, n_target, rng)
        b = C.Builder(name + '_clumps', seed)
        zs = [c.z for c in chosen] or [0]; zlo, zhi = min(zs), max(zs)
        # average spacing decides clump size so the crown reads as one mass with gaps
        sp = _mean_nn(chosen)
        for c in chosen:
            t = (c.z - zlo) / max(1e-3, zhi - zlo)
            if kind == 'pine':
                keys = ['pine', 'pine_lt']
                r = sp * rng.uniform(0.75, 0.95) * (1.15 - 0.45 * t)
                b.ico(C.mat(keys[rng.random() < 0.35 + 0.3 * t]), r, c, scale=(1.25, 1.25, 0.55), jitter=0.12, rot=rng.uniform(0, 6), subdiv=1)
            else:
                if kind == 'round': keys = ['leaf_dk', 'leaf', 'leaf_lt']
                else: keys = ['leaf_rust', 'leaf_gold', 'leaf_gold']
                k = keys[min(2, int(t * 2.2 + rng.uniform(-0.6, 0.6)))] if kind == 'round' else (keys[0] if rng.random() < 0.3 else keys[1])
                r = sp * rng.uniform(0.7, 0.95)
                b.ico(C.mat(k), r, c, scale=(1, 1, 0.85), jitter=0.14, rot=rng.uniform(0, 6), subdiv=1)
        clumps = b.build()
        ob = _join(trunk, clumps, name)

    else:
        real = option == 3
        if kind == 'autumn':
            bm_ = tex_mat(f'o{option}_birch', 'birch_real.png' if real else 'birch_semi.png', 'birch_real_n.png' if real else None, rough=0.8)
        else:
            bm_ = tex_mat(f'o{option}_bark', 'bark_real.png' if real else 'bark_semi.png', 'bark_real_n.png' if real else None, rough=0.9, nstrength=1.2)
        bark_uvs(trunk, tile_m=0.9 if real else 1.4)
        trunk.data.materials.clear(); trunk.data.materials.append(bm_)
        for poly in trunk.data.polygons: poly.use_smooth = True
        leaf_img = ('needle_' if kind == 'pine' else 'leaf_') + ('real' if real else 'semi') + '.png'
        lm = tex_mat(f'o{option}_{"needle" if kind == "pine" else "leaf"}', leaf_img, rough=0.75 if real else 0.85, alpha=True, vcol=True)
        leaves.data.materials.clear(); leaves.data.materials.append(lm)
        if leaves.data.uv_layers: leaves.data.uv_layers[0].name = 'UVMap'
        if trunk.data.uv_layers: trunk.data.uv_layers[0].name = 'UVMap'
        # per-card tint: palette hue, darker inside / lower down, lighter on the sunny top
        me = leaves.data
        attr = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        zs = [p.center.z for p in me.polygons]; zlo, zhi = min(zs), max(zs)
        cx = sum((p.center.x for p in me.polygons)) / len(me.polygons); cy = sum((p.center.y for p in me.polygons)) / len(me.polygons)
        rmax = max(math.hypot(p.center.x - cx, p.center.y - cy) for p in me.polygons) or 1
        pal = (TINTS_REAL if real else TINTS)[kind]
        for poly in me.polygons:
            t = (poly.center.z - zlo) / max(1e-3, zhi - zlo)
            out = math.hypot(poly.center.x - cx, poly.center.y - cy) / rmax
            c = _srgb(rng.choice(pal))
            shade = (0.8 + 0.25 * t) * (0.85 + 0.2 * out) if real else (0.88 + 0.2 * t)
            c = tuple(min(1, x * shade * rng.uniform(0.92, 1.06)) for x in c)
            # vertex colours are stored linear
            cl = tuple(C.srgb_to_lin(x) for x in c)
            for li in poly.loop_indices: attr.data[li].color = (*cl, 1)
        # trunk needs the same attribute so the join keeps it (white = no tint)
        ta = trunk.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        for d in ta.data: d.color = (1, 1, 1, 1)
        ob = _join(trunk, leaves, name)
    # base of the trunk at z = 0
    # base at z = 0 and the style guide's heights (the hole scatter multiplies these by 0.85-1.35, like the kit)
    zs = [v.co.z for v in ob.data.vertices]; zmin, zmax = min(zs), max(zs)
    k = HEIGHT[kind] / (zmax - zmin)
    ob.data.transform(Matrix.Diagonal((k, k, k, 1)) @ Matrix.Translation((0, 0, -zmin)))
    return ob

def _join(a, b, name):
    bpy.ops.object.select_all(action='DESELECT')
    a.select_set(True); b.select_set(True); bpy.context.view_layer.objects.active = a
    bpy.ops.object.join()
    a.name = name; a.data.name = name
    return a

def _spread(pts, n, rng):
    """Pick n well-spread points (farthest-point sampling)."""
    if not pts: return []
    pts = list(pts); rng.shuffle(pts)
    pts = pts[:1500]
    chosen = [pts[0]]
    d = [(p - chosen[0]).length for p in pts]
    while len(chosen) < min(n, len(pts)):
        i = max(range(len(pts)), key=lambda k: d[k])
        chosen.append(pts[i])
        d = [min(d[k], (pts[k] - pts[i]).length) for k in range(len(pts))]
    return chosen

def _mean_nn(pts):
    if len(pts) < 2: return 0.8
    return sum(min((p - q).length for q in pts if q is not p) for p in pts) / len(pts)

def stats(ob):
    me = ob.data
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    alpha = any(getattr(m, 'surface_render_method', '') == 'DITHERED' and any(n.type == 'MATH' and n.operation == 'ROUND' for n in m.node_tree.nodes) for m in me.materials if m and m.use_nodes)
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    dims = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    return dict(tris=tris, materials=len(me.materials), alpha=alpha, height=round(dims[2], 2), width=round(max(dims[0], dims[1]), 2),
                mats=[m.name for m in me.materials])

HEIGHT = {'round': 6.0, 'autumn': 6.4, 'pine': 6.6}
KINDS = ['round', 'autumn', 'pine']
LABELS = {'round': 'broadleaf', 'autumn': 'autumn birch', 'pine': 'pine'}
OPTIONS = {1: 'Richer stylized', 4: 'Stylized painterly', 2: 'Semi-realistic', 3: 'Realistic'}


# ───────── option 4: stylized painterly ─────────
PAINT = {   # dark core -> mid -> light tip (sRGB)
    'round':  ('#24521F', '#4E9A34', '#B9D257'),
    'autumn': ('#8A3E1A', '#D98A2E', '#F7D468'),
    'pine':   ('#173F27', '#2F7438', '#9CC24C'),
}
def _ramp(cols, t):
    a, b, c = (_srgb(x) for x in cols)
    t = max(0.0, min(1.0, t))
    return _mix(a, b, t / 0.55) if t < 0.55 else _mix(b, c, (t - 0.55) / 0.45)

def _foliage_mat():
    name = 'o4_foliage'
    if name in _M: return _M[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.85
    try: b.inputs['Specular IOR Level'].default_value = 0.2
    except Exception: pass
    _M[name] = m
    return m

def _painterly(kind, trunk, leaves, name, rng, seed):
    """Sapling trunk + limbs with a painted bark texture; foliage = smooth soft pads coloured by vertex colour
    (dark core, light tips, darker inside the canopy). Two materials per tree."""
    img = 'birch_paint.png' if kind == 'autumn' else 'bark_paint.png'
    bmat = tex_mat(f'o4_{"birch" if kind == "autumn" else "bark"}', img, rough=0.9)
    bark_uvs(trunk, tile_m=1.6)
    trunk.data.materials.clear(); trunk.data.materials.append(bmat)
    for poly in trunk.data.polygons: poly.use_smooth = True
    if trunk.data.uv_layers: trunk.data.uv_layers[0].name = 'UVMap'
    bm = bmesh.new(); col = bm.loops.layers.color.new('Col')
    pal = PAINT[kind]
    splines = LAST_SPLINES
    trunk_pts = max(splines, key=lambda s: s[1][0])[0]
    ztop = max(p.z for p in trunk_pts)
    axis = Vector((trunk_pts[0].x, trunk_pts[0].y))

    def blob(center, length, width, thick, segs, rings, shade_fn, droop=0.0, fwd=Vector((1, 0, 0)), hump=0.0, lumpy=0.0):
        """A soft pad: a UV sphere stretched along fwd, optionally drooping toward its tip; shade_fn(unit, along) -> 0..1."""
        res = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
        f = Vector((fwd.x, fwd.y, 0)).normalized(); sd = Vector((-f.y, f.x, 0))
        shade = {}
        for v in res['verts']:
            u = v.co.copy()
            k = 1 + rng.uniform(-lumpy, lumpy)
            along = (u.x + 1) / 2
            lz = u.z * thick * k + hump * thick * (1 - abs(u.y)) * max(0, -u.x) - droop * along ** 2
            v.co = center + f * (u.x * length * k) + sd * (u.y * width * k) + Vector((0, 0, lz))
            shade[v] = shade_fn(u, along, v.co)
        for fc in {fc for v in res['verts'] for fc in v.link_faces}:
            fc.smooth = True
            for l in fc.loops:
                l[col] = (*_ramp(pal, shade[l.vert][0]), 1.0) if False else (*[x * shade[l.vert][1] for x in _ramp(pal, shade[l.vert][0])], 1.0)

    if kind == 'pine':
        branches = [s for s in splines if s[0] is not trunk_pts]
        crown_r = max(((pts[-1].xy - axis).length for pts, _ in branches), default=2.0)
        for pts, rad in branches:
            L = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
            if L < 0.2: continue
            base, tip = pts[0], pts[-1]
            d = tip - base; fwd = Vector((d.x, d.y, 0))
            if fwd.length < 1e-3: continue
            hf = base.z / ztop
            for (a, ln, w, lift) in ((0.5, 0.62, 0.36, 0.18), (0.8, 0.42, 0.28, 0.02)):   # inner tier pad + a lower, outer one
                c = base + d * a + Vector((0, 0, lift * L))
                def sh(u, along, co, hf=hf):
                    up = max(0.0, u.z)
                    t = 0.08 + 0.92 * along ** 1.3 + 0.3 * up - 0.3 * max(0.0, -u.z)
                    r = (co.xy - axis).length / max(0.6, crown_r)
                    ao = (0.62 + 0.38 * min(1.0, r)) * (0.85 + 0.15 * hf)
                    return t, ao
                blob(c, L * ln, max(0.22, L * w), max(0.1, L * 0.12), 8, 4, sh, droop=L * 0.34 * ln / 0.62, fwd=fwd.normalized(), hump=0.6)
        tp = Vector((trunk_pts[-1].x, trunk_pts[-1].y, ztop - 0.55))
        blob(tp, 0.38, 0.38, 0.9, 8, 6, lambda u, a, co: (0.35 + 0.6 * (u.z * 0.5 + 0.5), 1.0))
    else:
        pts = [leaves.matrix_world @ p.center for p in leaves.data.polygons] if leaves else []
        if leaves: bpy.data.objects.remove(leaves, do_unlink=True)
        chosen = _spread(pts, 26 if kind == 'round' else 22, rng)
        cen = sum(chosen, Vector()) / len(chosen)
        crown_r = max((c - cen).length for c in chosen) or 2.0
        sp = _mean_nn(chosen)
        for c in chosen:
            r = sp * rng.uniform(0.72, 0.9)
            out = (c - cen); out = out.normalized() if out.length > 1e-3 else Vector((0, 0, 1))
            depth = (c - cen).length / crown_r
            tint = rng.uniform(-0.06, 0.06)
            def sh(u, along, co, out=out, depth=depth, tint=tint):
                n = u.normalized()
                t = 0.02 + 0.6 * (n.z * 0.5 + 0.5) + 0.5 * max(0.0, n.dot(out)) + tint
                ao = 0.6 + 0.4 * min(1.0, ((co - cen).length / crown_r))
                return t, ao
            blob(c, r * 1.15, r, r * 0.8, 8, 6, sh, fwd=Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)) + Vector((1e-3, 0, 0)), lumpy=0.08)
    me = bpy.data.meshes.new(name + '_foliage'); bm.to_mesh(me); bm.free()
    me.materials.append(_foliage_mat())
    for poly in me.polygons: poly.use_smooth = True
    fol = bpy.data.objects.new(name + '_foliage', me); bpy.context.scene.collection.objects.link(fol)
    ta = trunk.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for d in ta.data: d.color = (1, 1, 1, 1)
    return _join(trunk, fol, name)
