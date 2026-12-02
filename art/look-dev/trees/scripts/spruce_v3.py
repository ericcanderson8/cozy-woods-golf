# Spruce v3 (round 8): a slim, tall spruce of drooping tiers of brush-stroke branch clumps.
#   trunk : bare for about the lower third, barked (vertex colours), faceted
#   core  : an angular 6-sided dark cone inside the crown that shows between the clumps
#   clump : one folded card (a shallow V crease down the middle, so one side is lit and one shaded) that hangs
#           steeply down, bends further, and flicks its stiff tip up (most on the bottom tier); every clump is two
#           cards: a long darker one and a shorter, lighter one laid on top
#   edge  : a small painted RGBA texture (spruce_needles.png): the card's body plus strands raking out to the sides
#           and the tip that fade to transparent; the game alpha-tests it (alphaTest 0.5), so the outline is a
#           feathery fringe of strokes and the shadows are feathery too
#   tiers : 9-12 tiers of 4-7 clumps, long at the bottom and short at the top (narrow top, flared bottom)
#   top   : one soft tapered point
#   colour: vertex colours x the texture; the round trees' greens (#336B58 / #4A9258 / #B2CC55): lime on top of
#           each tier, mid green further down the clump, dark undersides (the game darkens back faces: *backdark*)
#   shading: flat (crisp facets); the material name keeps the exported normals in the game (*smooth*)
#
# Run: Blender -b -P spruce_v3.py -- [export] [lineup] [ref] [samples=N]
import bpy, bmesh, os, sys, math, random, json
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import tree_v2 as T
from tree_v2 import lin, mix, C

GRAD = ('#336B58', '#4A9258', '#B2CC55')          # the round trees' greens
DARK, MID, LIME = (lin(h) for h in GRAD)
LEAF = lin('#7DB15A')                               # between mid and lime: the lit top of a clump, kept green (lime x shade = olive)
CORE = lin('#1E4236')
SEEDS = (411, 422, 433, 444, 455)
U_W = 0.8                                          # cards use u 0..U_W; u > 0.9 is plain white (trunk, core, top);
WHITE_UV = (0.93, 0.5)                             # the gap keeps the white out of the card edges in the mipmaps

STYLES = {
    # flare: extra length on the bottom third; pitch: how steeply the clumps start down; shape: length falloff up
    # the crown; walk: how much each tier drifts from the one below (droop, width, spin, length)
    'classic':  dict(flare=0.45, pitch=(30, 36), shape=(1.1, 1.3), base=(0.25, 0.3), walk=1.0),
    'wide':     dict(flare=0.6, pitch=(27, 32), shape=(1.0, 1.15), base=(0.2, 0.25), walk=1.0, L=1.12),
    'slender':  dict(flare=0.3, pitch=(36, 42), shape=(1.3, 1.6), base=(0.3, 0.35), walk=0.8, L=0.85),
    'droopy':   dict(flare=0.55, pitch=(33, 38), shape=(1.1, 1.3), base=(0.22, 0.27), walk=1.3, bend=1.08),
    'shaggy':   dict(flare=0.6, pitch=(28, 34), shape=(1.0, 1.25), base=(0.24, 0.3), walk=1.7),
}
STYLE_OF = {411: 'classic', 422: 'wide', 433: 'slender', 444: 'droopy', 455: 'shaggy'}

def params(seed):
    """Seeded shape: a style (classic / wide / slender / droopy / shaggy) plus height, crown start, tier count,
    bottom flare, how fast the clumps shorten up the crown, droop (pitch/bend), the tip flick, spin and lean."""
    r = random.Random(seed * 13 + 5)
    st = STYLES[STYLE_OF.get(seed, ('classic', 'wide', 'slender', 'droopy', 'shaggy')[seed % 5])]
    H = r.uniform(6.8, 8.8)
    return dict(seed=seed, style=STYLE_OF.get(seed, 'classic'), height=H, trunk='spruce',
                base=r.uniform(*st['base']),        # crown bottom (the lowest clump tips), fraction of H
                tiers=r.choice((11, 12, 13, 14)),
                L0=r.uniform(1.6, 1.9) * H / 7.5 * st.get('L', 1.0),   # bottom clump length
                flare=st['flare'],
                Ltop=r.uniform(0.45, 0.6),
                shape=r.uniform(*st['shape']),
                pitch=r.uniform(*st['pitch']), bend=r.uniform(42, 58) * st.get('bend', 1.0), flick=r.uniform(34, 50),
                walk=st['walk'],
                spin=r.uniform(0, 6.3), lean=r.uniform(0.0, 0.35), lean_a=r.uniform(0, 6.3))

# ───────── the painted strand texture ─────────
def needle_image(seed=3, w=256, h=512):
    """RGBA: grey-white strokes (the vertex colours tint them) with alpha. v (rows) runs from the clump's root (0)
    to its tip (1), u across it with the midrib at u = U_W/2. A solid body, then ~1100 strands raking out from the
    midrib toward the tip and sides, each tapering and fading to transparent, so alpha-testing leaves a fringe of
    pointed strokes. The column u > 0.9 is solid white for the trunk and core."""
    import numpy as np
    rng = random.Random(seed)
    A = np.zeros((h, w), np.float32); V = np.full((h, w), 0.95, np.float32)
    cw = U_W * w; mid = cw / 2
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h; c = np.abs(xx - mid) / mid               # 0 at the midrib, 1 at the card edge
    # body: widens fast from the root, tapers to a point at the tip (leaves room for the strands to reach out)
    hw = np.minimum(1.0, 0.35 + v * 1.5) * (1 - np.clip((v - 0.45) / 0.55, 0, 1) ** 1.4 * 0.92) * 0.62
    body = (c < hw) & (xx < cw)
    A[body] = 1.0
    def stroke(x0, y0, ang, L, wid, bright, paint=False):
        dx, dy = math.sin(ang), math.cos(ang)
        n = int(L * 2)
        for i in range(n):
            t = i / max(1, n - 1)
            x = x0 + dx * L * t; y = y0 + dy * L * t
            a = 1.0 - t ** 1.3                           # fades toward the strand tip
            r = wid * (1 - 0.7 * t)
            ix0, ix1 = int(max(0, x - r - 1)), int(min(cw - 1, x + r + 1)); iy0, iy1 = int(max(0, y - r - 1)), int(min(h - 1, y + r + 1))
            if ix1 < ix0 or iy1 < iy0: continue
            sx = xx[iy0:iy1 + 1, ix0:ix1 + 1] - x; sy = yy[iy0:iy1 + 1, ix0:ix1 + 1] - y
            k = np.clip(1 - np.sqrt(sx * sx + sy * sy) / (r + 0.6), 0, 1) * a
            sub = A[iy0:iy1 + 1, ix0:ix1 + 1]; vs = V[iy0:iy1 + 1, ix0:ix1 + 1]
            if paint:                                    # inside the body: brush streaks (colour only)
                m = k > 0.25; vs[m] = vs[m] * 0.4 + bright * 0.6
            else:
                m = k > sub; vs[m] = bright; sub[m] = k[m]
    # brush streaks over the body, raking out from the midrib like the strands
    for _ in range(700):
        vy = rng.uniform(0.0, 0.95); side = rng.choice((-1, 1))
        x0 = mid + side * rng.uniform(0.0, 0.5) * mid * 0.62
        stroke(x0, vy * h, side * math.radians(rng.uniform(12, 30)), rng.uniform(25, 70), rng.uniform(1.0, 2.2), rng.uniform(0.8, 1.0), paint=True)
    for _ in range(1300):
        vy = rng.uniform(0.04, 0.97)
        side = rng.choice((-1, 1))
        hwv = min(1.0, 0.35 + vy * 1.5) * (1 - max(0.0, (vy - 0.45) / 0.55) ** 1.4 * 0.92) * 0.62
        x0 = mid + side * rng.uniform(0.15, 0.95) * hwv * mid
        y0 = vy * h
        tipness = max(0.0, (vy - 0.55) / 0.45)
        ang = side * math.radians(rng.uniform(22, 42) * (1 - 0.75 * tipness))   # rake out, straighter near the tip
        L = rng.uniform(0.18, 0.38) * mid * (1 + 1.2 * tipness) / max(0.25, math.sin(abs(ang)) + 0.4 * tipness)
        L = min(L, h * 0.22)
        stroke(x0, y0, ang, L, rng.uniform(1.0, 1.9), rng.uniform(0.82, 1.0))
    A[:, int(0.89 * w):int(0.97 * w)] = 1.0; V[:, int(0.89 * w):int(0.97 * w)] = 1.0   # (transparent past 0.97: the texture repeats, u=0 must not see white)
    # pad: every transparent texel takes a mid strand tone (alpha stays 0), so filtering / mipmapping at the
    # strand edges can only pull the colour toward the strands, never toward white
    V[A < 0.5] = 0.86
    px = np.ones((h, w, 4), np.float32)
    g = np.clip(V, 0, 1); g = np.where(g <= 0.0031308, g * 12.92, 1.055 * np.power(g, 1 / 2.4) - 0.055)
    px[:, :, 0] = px[:, :, 1] = px[:, :, 2] = g; px[:, :, 3] = A
    im = bpy.data.images.new('spruce_needles', w, h, alpha=True)
    im.pixels.foreach_set(px.ravel())
    path = os.path.join(T.EXPORTS, 'spruce_needles.png')
    im.filepath_raw = path; im.file_format = 'PNG'; im.save(); im.pack()
    return im

def needle_material(img):
    name = 'tree_v2_smooth_facet_backdark_alpha'   # facet: the game does not flip the back-face normal (backdark shades it)      # smooth: keep the exported (flat) normals; alpha: alphaTest
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Linear'
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tx.outputs['Color'], mul.inputs[6]); nt.links.new(a.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs['Base Color'])
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5
    nt.links.new(tx.outputs['Alpha'], gt.inputs[0]); nt.links.new(gt.outputs[0], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.95
    try: b.inputs['Specular IOR Level'].default_value = 0.1
    except Exception: pass
    try: m.blend_method = 'CLIP'; m.alpha_threshold = 0.5
    except Exception: pass
    try: m.surface_render_method = 'DITHERED'
    except Exception: pass
    m.use_backface_culling = False
    return m

# ───────── geometry ─────────
def card_drop(L, pitch, bend, flick, S=4):
    z = lo = 0.0
    for i in range(S):
        t = i / S; th = math.radians(-pitch - bend * t + flick * t ** 3); z += math.sin(th) * L / S; lo = min(lo, z)
    return -lo

def card(bm, uvl, cl, M, L, Wk, pitch, bend, flick, fold, col_fn, S=4):
    """One folded clump card in local space: x out along the clump, y across, z up; transformed by M. The heading
    starts `pitch` degrees below horizontal, bends further down by `bend` and flicks back up by `flick` at the tip.
    Faces: per station a left / midrib / right vertex; the midrib is raised (fold) so the halves slope like a roof."""
    pts = []; p = Vector((0, 0, 0)); ds = L / S
    for i in range(S + 1):
        t = i / S
        pts.append((t, p.copy()))
        th = math.radians(-pitch - bend * t + flick * t ** 3)
        p = p + Vector((math.cos(th), 0, math.sin(th))) * ds
    rows = []
    for t, q in pts:
        w = L * Wk * (0.5 + 0.5 * min(1.0, t * 1.8))
        row = []
        for side, u in ((-1, 0.012), (0, U_W / 2), (1, U_W - 0.012)):
            co = q + Vector((0, side * w, (fold * w if side == 0 else 0.0)))
            vert = bm.verts.new(M @ co)
            row.append((vert, (u, min(0.995, t)), col_fn(t, side)))
        rows.append(row)
    for A, B in zip(rows, rows[1:]):
        for k in range(2):
            quad = (A[k], A[k + 1], B[k + 1], B[k])
            f = bm.faces.new([q[0] for q in quad])
            # wind so the face normal points up (the lit top of the clump)
            f.normal_update()
            if f.normal.z < 0: f.normal_flip()
            for loop in f.loops:
                rec = next(q for q in quad if q[0] == loop.vert)
                loop[uvl].uv = rec[1]; loop[cl] = (*rec[2], 1.0)

def solid(bm, uvl, cl, faces, colour_fn):
    for f in faces:
        for loop in f.loops:
            loop[uvl].uv = WHITE_UV; loop[cl] = (*colour_fn(loop.vert.co), 1.0)

def build(i=0, seed=None):
    seed = SEEDS[i] if seed is None else seed
    P = params(seed); rng = random.Random(seed)
    H = P['height']
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap'); cl = bm.loops.layers.float_color.new('Col')
    # trunk: reuse tree_v2's spruce trunk, then copy its faces in with bark colours
    tbm = bmesh.new(); path, radii = [], []
    for k in range(8):
        t = k / 7
        path.append(Vector((0, 0, -0.05 + t * (H - 0.9)))); radii.append(0.25 * (1 - t) + 0.03 * t + 0.13 * max(0, 1 - t * 7) ** 2)
    T._tube(tbm, path, radii, 9, rng, ridge=0.12, twist=0.04, nz=0.06)
    tme = bpy.data.meshes.new('trunk'); tbm.to_mesh(tme); tbm.free()
    tr = bpy.data.objects.new('trunk', tme); bpy.context.scene.collection.objects.link(tr)
    T._trunk_colour(tr, P, rng)
    me = tr.data
    col = me.color_attributes['Col'].data
    vmap = [bm.verts.new(v.co) for v in me.vertices]
    for p in me.polygons:
        try: f = bm.faces.new([vmap[k] for k in p.vertices])
        except ValueError: continue
        for loop, li in zip(f.loops, p.loop_indices):
            loop[uvl].uv = WHITE_UV; loop[cl] = tuple(col[li].color)
    bpy.data.objects.remove(tr, do_unlink=True)
    n_trunk = len(bm.faces)
    # tiers
    nt = P['tiers']; zb = H * P['base']
    L0, Lt = P['L0'], P['Ltop']
    # attach heights: the bottom tier hangs down to zb; the top tier sits under the point
    drop0 = card_drop(L0 * (1 + P['flare']), P['pitch'] * 0.85, P['bend'] * 0.8, P['flick'] * 1.25)
    za, zt = zb + drop0, H - 0.75
    yaw0 = P['spin']; core_prof = []; skirts = []
    cards = 0
    # each tier is the one below with a small random step (a random walk): droop, width, length, spin and clump
    # count drift tier to tier, so neighbours differ visibly but smoothly
    wk = P['walk']; d_k, w_k, l_k, n_f = 1.0, 1.0, 1.0, 0.0
    cone = lambda hh: (1 - hh) ** P['shape'] * (1 + P['flare'] * max(0.0, 1 - hh / 0.4) ** 1.5)
    for ti in range(nt):
        h = ti / (nt - 1)
        z = za + (zt - za) * h ** 0.95
        d_k = min(1.2, max(0.82, d_k + rng.gauss(0, 0.09 * wk)))
        w_k = min(1.3, max(0.75, w_k + rng.gauss(0, 0.08 * wk)))
        l_k = min(1.2, max(0.85, l_k + rng.gauss(0, 0.06 * wk)))
        n_f = min(1.0, max(-1.0, n_f + rng.gauss(0, 0.5 * wk)))
        L = (Lt + (L0 - Lt) * cone(h) / cone(0) * (1 + P['flare'])) * l_k
        n = max(3, round(5 - 2 * h ** 0.8 + n_f))
        yaw0 += math.pi / n + rng.uniform(-0.45, 0.45) * wk
        low = max(0.0, 1 - h / 0.35)                     # bottom third: flatter so it flares out
        core_prof.append((z - 0.2, 0.1 + 0.3 * L))
        skirts.append((z, L, P['pitch'] * (1 - 0.15 * low) * d_k + 6 * h, P['bend'] * (0.8 + 0.3 * h) * d_k))   # wide enough that gaps between clumps show the dark core, not sky
        tier_light = 0.95 + 0.2 * h                      # lower tiers a touch darker, upper ones brighter
        for j in range(n):
            yaw = yaw0 + 2 * math.pi * j / n + rng.uniform(-0.22, 0.22)
            Lj = L * rng.uniform(0.88, 1.1)
            pitch = (P['pitch'] * (1 - 0.15 * low) * rng.uniform(0.9, 1.1) + 6 * h) * d_k
            bend = P['bend'] * rng.uniform(0.85, 1.15) * (0.8 + 0.3 * h) * d_k
            pitch, bend = min(pitch, 42.0), min(bend, 56.0)     # no clump hangs straight down
            flick = P['flick'] * rng.uniform(0.8, 1.2) * (1.25 if ti == 0 else 1.0 if ti < 3 else 0.8)
            roll = math.radians(rng.uniform(-10, 10))
            base = Matrix.Translation((math.cos(yaw) * 0.06, math.sin(yaw) * 0.06, z + rng.uniform(-0.07, 0.07))) @ Matrix.Rotation(yaw, 4, 'Z')
            # long, darker card
            def c_main(t, side, k=tier_light):
                c = mix(MID, DARK, min(1.0, 0.15 + 0.8 * t))
                c = tuple(x * (1 - 0.4 * t ** 1.3) for x in c)
                return tuple(x * k * (0.94 if side else 1.0) for x in c)
            card(bm, uvl, cl, base @ Matrix.Rotation(roll, 4, 'X'), Lj, 0.62 * w_k, pitch, bend, flick, 0.32, c_main)
            # shorter, lighter card on top (the lime top of the tier)
            def c_top(t, side, k=tier_light):
                c = mix(LIME, LEAF, min(1.0, 0.1 + 1.3 * t))
                c = mix(c, MID, 0.85 * t ** 1.2)         # the tip blends into the long card under it
                return tuple(x * k * (0.95 if side else 1.0) for x in c)
            dy = rng.uniform(-0.2, 0.2)
            # it starts a third of the way out along the long card (so the tier above doesn't hide it) and follows it
            t0 = 0.25; q = Vector((0, 0, 0)); ds = Lj / 4
            for st in range(1):
                tt = st / 4
                th = math.radians(-pitch - bend * tt + flick * tt ** 3); q += Vector((math.cos(th), 0, math.sin(th))) * ds
            p_top = pitch + bend * t0 - flick * t0 ** 3
            top = base @ Matrix.Rotation(roll, 4, 'X') @ Matrix.Translation(q + Vector((0, 0, 0.08))) @ Matrix.Rotation(dy, 4, 'Z')
            card(bm, uvl, cl, top, Lj * rng.uniform(0.72, 0.82), 0.6 * w_k, p_top * 0.9, bend * 0.6, flick * 0.9, 0.36, c_top, S=3)
            cards += 2
    # a dark skirt under each tier (round 10): an 8-sided cone from the trunk out to ~90% of the clumps' reach,
    # so a thin gap between two hanging clumps shows dark underside, not a bright sliver of sky
    sf = []
    for si, (z, L, pit, bnd) in enumerate(skirts):
        q = Vector((0, 0, 0))
        for st in range(3):
            th = math.radians(-pit - bnd * st / 4); q += Vector((math.cos(th), 0, math.sin(th))) * L / 4
        kf = 0.6 if si == 0 else 0.92                    # the bottom one stays well inside (no hard edge from below)                    # the bottom one stays well inside (no hard edge from below)
        rr, dz = 0.1 + q.x * kf, q.z * kf
        a0 = rng.uniform(0, 1)
        inner = [bm.verts.new(Vector((math.cos(a0 + 2 * math.pi * k / 8) * 0.1, math.sin(a0 + 2 * math.pi * k / 8) * 0.1, z - 0.05))) for k in range(8)]
        outer = [bm.verts.new(Vector((math.cos(a0 + 2 * math.pi * k / 8) * rr, math.sin(a0 + 2 * math.pi * k / 8) * rr, z - 0.05 + dz))) for k in range(8)]
        for k in range(8):
            f = bm.faces.new((inner[k], outer[k], outer[(k + 1) % 8], inner[(k + 1) % 8]))
            f.normal_update()
            if f.normal.z < 0: f.normal_flip()
            sf.append(f)
    solid(bm, uvl, cl, sf, lambda co: tuple(x * 0.55 for x in DARK))
    # angular core: a 6-sided dark cone through the crown
    prof = [(za - 0.6, 0.05)] + core_prof + [(H - 0.55, 0.05)]
    rings = []
    for z, r in prof:
        rings.append([bm.verts.new(Vector((math.cos(a) * r, math.sin(a) * r, z))) for a in (2 * math.pi * k / 6 + 0.3 for k in range(6))])
    cf = []
    for A, B in zip(rings, rings[1:]):
        for k in range(6): cf.append(bm.faces.new((A[k], A[(k + 1) % 6], B[(k + 1) % 6], B[k])))
    solid(bm, uvl, cl, cf, lambda co: mix(CORE, DARK, min(1.0, max(0.0, (co.z - za) / (H - za)))))
    # the top: one soft tapered point, gently curved
    zs = H - 1.0; ring_r = (0.17, 0.12, 0.07, 0.0)
    pts = []
    for k, r in enumerate(ring_r):
        zz = zs + (H - zs) * k / 3; bend_x = 0.05 * (k / 3) ** 2
        if r == 0: pts.append([bm.verts.new(Vector((bend_x, 0, H)))]); continue
        pts.append([bm.verts.new(Vector((bend_x + math.cos(a) * r, math.sin(a) * r, zz))) for a in (2 * math.pi * q / 6 for q in range(6))])
    tf = []
    for A, B in zip(pts, pts[1:]):
        for k in range(6):
            if len(B) == 1: tf.append(bm.faces.new((A[k], A[(k + 1) % 6], B[0])))
            else: tf.append(bm.faces.new((A[k], A[(k + 1) % 6], B[(k + 1) % 6], B[k])))
    solid(bm, uvl, cl, tf, lambda co: mix(MID, LIME, min(1.0, max(0.0, (co.z - zs) / 1.0)) * 0.9))
    # slight lean: shear the crown over (the base stays put)
    lv = Vector((math.cos(P['lean_a']), math.sin(P['lean_a']), 0)) * P['lean']
    for vt in bm.verts:
        k = max(0.0, vt.co.z / H) ** 1.5; vt.co.x += lv.x * k; vt.co.y += lv.y * k
    bm.normal_update()
    me = bpy.data.meshes.new(f'tree_spruce_v{i}'); bm.to_mesh(me); bm.free()
    # flat: one normal per face (crisp facets), turned to face up and tipped further up so the hanging clumps take
    # the sky light (a pure side/down normal picks up the olive ground bounce)
    ns = []
    for p in me.polygons:
        n = p.normal.copy()
        if n.z < 0 and p.index >= n_trunk: n = -n
        if p.index >= n_trunk: n = (n + Vector((0, 0, 0.35))).normalized()
        ns += [tuple(n)] * p.loop_total
    for p in me.polygons: p.use_smooth = False
    me.normals_split_custom_set(ns)
    ob = bpy.data.objects.new(f'tree_spruce_v{i}', me); bpy.context.scene.collection.objects.link(ob)
    img = bpy.data.images.get('spruce_needles') or needle_image()
    me.materials.append(needle_material(img))
    me.color_attributes.active_color = me.color_attributes['Col']
    print('SPRUCE', i, seed, 'tiers', nt, 'cards', cards, 'trunk tris', n_trunk, 'tris', T.tris(ob))
    return ob, P

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['export']
    samples = next((int(a.split('=')[1]) for a in argv if a.startswith('samples=')), 16)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'export' in argv:
        st = {}
        for i in range(5):
            ob, P = build(i)
            p = os.path.join(T.EXPORTS, f'tree_spruce_v{i}.glb'); T.export(ob, p)
            st[f'spruce_v{i}'] = dict(seed=P['seed'], tris=T.tris(ob), size_m=T.bbox(ob), tiers=P['tiers'], glb_kb=round(os.path.getsize(p) / 1024))
            print('TREE', json.dumps(st[f'spruce_v{i}']))
            bpy.data.objects.remove(ob, do_unlink=True)
        json.dump(st, open(os.path.join(T.TREES, 'stats_spruce_v3.json'), 'w'), indent=1)
    if 'lineup' in argv:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        T.ground_and_light(samples)
        for i in range(5):
            o, _ = build(i); o.location = ((i - 2) * 5.4, 0, 0); o.rotation_euler = (0, 0, 0.5)
        T.render(os.path.join(T.RENDERS, 'lineup-spruce.png'), (0.0, -36.0, 4.4), (0.0, 0.0, 3.9), 34, samples, res=(2000, 700))
    if 'ref' in argv:
        # one tree, framed upright like the reference (slightly below the crown, looking a little up)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        T.ground_and_light(samples)
        o, P = build(int(next((a.split('=')[1] for a in argv if a.startswith('v=')), 0))); o.rotation_euler = (0, 0, 0.3)
        H = P['height']
        T.render(os.path.join(T.RENDERS, 'spruce3-single.png'), (0.0, -13.5, H * 0.42), (0.0, 0.0, H * 0.5), 35, samples, res=(700, 1100))
        # framed like the reference crop (crown + the top of the trunk filling the frame)
        T.render(os.path.join(T.RENDERS, 'spruce3-refframe.png'), (0.0, -14.0, H * 0.55), (0.0, 0.0, H * 0.6), 52, samples, res=(920, 1610))
        T.render(os.path.join(T.RENDERS, 'spruce3-edge.png'), (2.2, -4.2, H * 0.55), (0.6, 0.0, H * 0.6), 40, samples, res=(1100, 900))
