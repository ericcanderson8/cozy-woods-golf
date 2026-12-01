# Golfer concepts: shared mesh helpers, clubs, the pose solver and the studio set.
# Blender 4.4 (bpy + bmesh). Imported by concepts.py and the render_* scripts in this folder.
# Conventions (Blender space, metres, +Z up): a golfer stands at the origin facing -Y (glTF export turns this
# into facing +Z, like the greybox golfer). Their left is +X, so a right-handed golfer's target line is +X.
# Every body part is its own object with its origin at its joint, so it can be rigged or posed later.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, Euler, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
GOLFERS = os.path.normpath(os.path.join(HERE, '..'))
sys.path.insert(0, os.path.normpath(os.path.join(GOLFERS, '..', 'look-dev', 'scripts')))
import common as C   # palette, sky, sun, render settings from the approved look-dev

# Proposed 8 player colours (sRGB). Red is last: the style guide keeps red for the flag.
PLAYER = {
    'blue': '#3D80DA', 'orange': '#EE8A2E', 'purple': '#9160CC', 'yellow': '#F1C63A',
    'teal': '#20AE9D', 'pink': '#EC70A8', 'cream': '#F1ECE2', 'red': '#D8463B',
}
BALL_R = 0.05

# ───────── colour + materials ─────────
def rgb(h):
    h = h.lstrip('#'); return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
def hexs(c): return '#%02X%02X%02X' % tuple(max(0, min(255, round(v * 255))) for v in c)
def shade(h, f):
    """f < 1 darkens, f > 1 mixes toward white."""
    c = rgb(h)
    return hexs([v * f for v in c] if f <= 1 else [v + (1 - v) * (f - 1) for v in c])

_MATS = {}
def hmat(h, rough=0.8, spec=0.3, metal=0.0):
    key = (h.upper(), rough, spec, metal)
    if key in _MATS: return _MATS[key]
    m = bpy.data.materials.new(f'g_{h.lstrip("#")}_{int(rough*100)}_{int(metal*10)}'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    col = (*[C.srgb_to_lin(v) for v in rgb(h)], 1)
    b.inputs['Base Color'].default_value = col
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    try: b.inputs['Specular IOR Level'].default_value = spec
    except Exception: pass
    m.diffuse_color = col; m.use_backface_culling = False
    _MATS[key] = m
    return m

def TRS(loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    if isinstance(scale, (int, float)): scale = (scale, scale, scale)
    return (Matrix.Translation(Vector(loc)) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
            @ Matrix.Diagonal((*scale, 1)))

# ───────── mesh builder ─────────
class MB:
    """Collects primitives into one bmesh (one mesh per body part), a material slot per colour.
    matfn(centre_local, ring, seg) may return a different material per face (stripes, collars, patterns)."""
    def __init__(self, name):
        self.name = name; self.bm = bmesh.new(); self.mats = []
    def slot(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def _paint(self, faces, m, matfn):
        for f, r, i in faces:
            mm = m
            if matfn:
                mm = matfn(f.calc_center_median(), r, i) or m
            f.material_index = self.slot(mm)
    def loft(self, m, rings, segs=8, mtx=None, cap0=True, cap1=True, matfn=None, phase=None):
        """rings: (z, rx, ry[, ox, oy]) listed bottom to top. phase defaults to a flat face at the front."""
        bm = self.bm; mtx = mtx or Matrix()
        if phase is None: phase = -math.pi / 2 + math.pi / segs
        vs = []
        for rg in rings:
            z, rx, ry = rg[:3]; ox = rg[3] if len(rg) > 3 else 0; oy = rg[4] if len(rg) > 4 else 0
            vs.append([bm.verts.new((ox + rx * math.cos(phase + 2 * math.pi * i / segs), oy + ry * math.sin(phase + 2 * math.pi * i / segs), z)) for i in range(segs)])
        faces = []
        for r in range(len(vs) - 1):
            for i in range(segs):
                j = (i + 1) % segs
                faces.append((bm.faces.new([vs[r][i], vs[r][j], vs[r + 1][j], vs[r + 1][i]]), r, i))
        if cap0: faces.append((bm.faces.new(list(reversed(vs[0]))), -1, 0))
        if cap1: faces.append((bm.faces.new(vs[-1]), len(vs) - 1, 0))
        self._paint(faces, m, matfn)
        for ring in vs:
            for v in ring: v.co = mtx @ v.co
        return faces
    def ico(self, m, r, mtx=None, subdiv=1, matfn=None, jitter=0.0, seed=1):
        import random
        rng = random.Random(seed); mtx = mtx or Matrix()
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=r)
        if jitter:
            for v in res['verts']: v.co += Vector([rng.uniform(-jitter, jitter) * r for _ in range(3)])
        faces = list({f for v in res['verts'] for f in v.link_faces})
        self._paint([(f, 0, 0) for f in faces], m, matfn)
        for v in res['verts']: v.co = mtx @ v.co
    def box(self, m, size, mtx=None, matfn=None, taper=1.0):
        """Box centred on the origin; taper < 1 shrinks the top face (x and y)."""
        mtx = mtx or Matrix()
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        for v in res['verts']:
            t = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * size[0] * t, v.co.y * size[1] * t, v.co.z * size[2]))
        faces = list({f for v in res['verts'] for f in v.link_faces})
        self._paint([(f, 0, 0) for f in faces], m, matfn)
        for v in res['verts']: v.co = mtx @ v.co
    def finish(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6)
        self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        for p in me.polygons: p.use_smooth = False
        return me

def tris_of(me): return sum(len(p.vertices) - 2 for p in me.polygons)

# ───────── clubs ─────────
# Club local frame = the ground at address: origin at the heel of the sole, +X = the face points at the target,
# -Y = toward the toe (away from the golfer), shaft rises toward +Y at the lie angle.
def make_club(kind, length, lie_deg, grip_hex='#4A3426', scale=1.0, name='club', head_hex=None):
    mb = MB(name); lie = math.radians(lie_deg)
    s = Vector((0, math.cos(lie), math.sin(lie)))
    steel, dark = hmat('#C9C3B7', rough=0.35, metal=0.6), hmat('#3B3430', rough=0.5)
    k = scale
    if kind == 'driver':
        # chunky persimmon-wood head (honey wood, dark face insert, cream sole plate)
        wood = hmat(head_hex or '#A8703A', rough=0.45, spec=0.5)
        def mf(c, r, i):
            if c.x > 0.035 * k: return dark
            if c.z < 0.012 * k: return hmat('#E9DEC8', rough=0.6)
            return None
        mb.ico(wood, 1.0, TRS((-0.05 * k, -0.07 * k, 0.034 * k), (0, 0, 8), (0.058 * k, 0.072 * k, 0.036 * k)), subdiv=2, matfn=mf)
        face = Vector((0.006 * k, -0.07 * k, 0.034 * k))
        hosel_top = 0.07 * k
    else:
        # mallet putter: rounded metal block with a white sight line
        metal = hmat(head_hex or '#B9B2A5', rough=0.3, metal=0.7)
        mb.loft(metal, [(0.0, 0.022 * k, 0.06 * k), (0.03 * k, 0.022 * k, 0.06 * k)], segs=8, mtx=TRS((-0.02 * k, -0.065 * k, 0), (0, 0, 0)))
        mb.box(hmat('#F3EFE6', rough=0.6), (0.006 * k, 0.05 * k, 0.003 * k), TRS((-0.02 * k, -0.065 * k, 0.031 * k)))
        face = Vector((0.002 * k, -0.065 * k, 0.016 * k))
        hosel_top = 0.05 * k
    # hosel + shaft + grip, all along s from the heel
    def seg(m, r0, r1, a, b, segs=6):
        L = b - a
        M = Matrix.Translation(s * a) @ (Vector((0, 0, 1)).rotation_difference(s)).to_matrix().to_4x4()
        mb.loft(m, [(0, r0, r0), (L, r1, r1)], segs=segs, mtx=M)
    seg(dark if kind == 'putter' else steel, 0.011 * k, 0.009 * k, 0.0, hosel_top)
    seg(steel, 0.0085 * k, 0.0085 * k, hosel_top, length - 0.26 * k)
    seg(hmat(grip_hex, rough=0.9), 0.0125 * k, 0.0155 * k, length - 0.26 * k, length)
    return dict(mesh=mb.finish(), kind=kind, length=length, lie=lie, shaft=s, face=face)

# ───────── pose solver ─────────
def frame(d, front):
    """3x3 rotation: local -Z -> d, local -Y as close as possible to `front`."""
    z = -Vector(d).normalized(); f = Vector(front)
    y = -(f - z * f.dot(z))
    if y.length < 1e-6: y = Vector((0, 1, 0)) - z * z.y
    y.normalize(); x = y.cross(z)
    return Matrix((x, y, z)).transposed()

def look_frame(fwd, up):
    """3x3 rotation: local -Y -> fwd, local +Z as close as possible to `up`."""
    y = -Vector(fwd).normalized(); u = Vector(up)
    z = u - y * u.dot(y); z.normalize(); x = y.cross(z)
    return Matrix((x, y, z)).transposed()

def two_bone(S, T, a, b, pole):
    d = T - S; L = d.length; reach = a + b
    L2 = min(max(L, abs(a - b) * 1.05 + 1e-4), reach * 0.999)
    dn = d.normalized()
    cosA = max(-1, min(1, (a * a + L2 * L2 - b * b) / (2 * a * L2))); sinA = math.sqrt(1 - cosA * cosA)
    p = Vector(pole) - dn * Vector(pole).dot(dn)
    if p.length < 1e-6: p = Vector((0, 1, 0)) - dn * dn.y
    p.normalize()
    E = S + dn * a * cosA + p * a * sinA
    return E, S + dn * L2, L / reach

def M4(rot3, loc): m = rot3.to_4x4(); m.translation = loc; return m
def Rx(a): return Matrix.Rotation(math.radians(a), 3, 'X')
def Ry(a): return Matrix.Rotation(math.radians(a), 3, 'Y')
def Rz(a): return Matrix.Rotation(math.radians(a), 3, 'Z')

POSES = ('stand', 'address', 'top', 'impact')   # 'finish' (follow-through) is also solved, for the game export

def solve(ch, pose, club, adj=None):
    """World (character-space) matrices for every part of character `ch` in `pose`, holding `club`
    (a make_club dict). Returns (mats, info) where info has the ball position (if any) and reach warnings."""
    K = ch['skel']; G = ch['golf'][club['kind']]
    adj = adj or {}; push, lift, pv = adj.get('push', 0.0), adj.get('lift', 0.0), adj.get('pole', 0)
    out, info = {}, {'warn': []}
    reach = K['upper'] + K['fore']
    def torso_m(alpha, side, yaw): return Rx(alpha) @ Ry(side) @ Rz(yaw)
    def shoulders(pel, T): return [pel + T @ Vector((sx * K['sw'], -K.get('sh_y', 0), K['sh_z'])) for sx in (1, -1)]  # [L, R]

    s = club['shaft']; Ls = club['length']
    grip_lead = s * (Ls - 0.05 * K.get('club_k', 1)); grip_trail = s * (Ls - 0.05 * K.get('club_k', 1) - K['hand_gap'])

    if pose == 'stand':
        alpha, side, yaw, pyaw = K.get('stand_tilt', 2), 0, 0, 0
        pel = Vector((0, 0, K['hip_z'] - 0.006))
        T = torso_m(alpha, side, yaw); P = Rz(pyaw)
        shL, shR = shoulders(pel, T)
        feet = [(Vector((K['hip_w'] * 1.1, 0.0, K['ankle_h'])), 9, 0), (Vector((-K['hip_w'] * 1.1, 0.0, K['ankle_h'])), -9, 0)]
        # club leans on the ground beside the trail (right) foot, held in the right hand
        hand_pt = shR + Vector((-0.04 - adj.get('out', 0.0), -0.12, -reach * 0.86))
        hand_pt.z = min(hand_pt.z, (Ls - 0.07) * 0.985)
        hosel = Vector((hand_pt.x - 0.16 * K.get('club_k', 1), hand_pt.y - 0.12, 0.0))
        dirw = (hand_pt - hosel).normalized()
        # rotate so the local shaft s maps to dirw and the toe (-Y) points out/forward
        def basis(a, t):
            a = a.normalized(); t = (t - a * t.dot(a)).normalized(); return Matrix((a, t, a.cross(t))).transposed()
        Rc = basis(dirw, Vector((-0.4, -1, 0))) @ basis(s, Vector((0, -1, 0))).transposed()
        Cm = M4(Rc, hosel)
        dist = (hand_pt - hosel).length
        if dist > Ls - 0.07:   # short club (putter): slide the head in under the hand so the grip reaches it
            Lh = Ls - 0.07; hz = min(hand_pt.z, Lh * 0.985); off = (hosel - hand_pt); off.z = 0; off.normalize()
            hosel = Vector((hand_pt.x, hand_pt.y, 0)) + off * math.sqrt(Lh * Lh - hz * hz)
            dirw = (hand_pt - hosel).normalized()
            Rc = basis(dirw, Vector((-0.4, -1, 0))) @ basis(s, Vector((0, -1, 0))).transposed(); Cm = M4(Rc, hosel)
            dist = (hand_pt - hosel).length
        gpt = Cm @ (s * min(Ls - 0.07, dist))
        hands = {'R': gpt, 'L': None}
        poles = {'L': T @ Vector((0.3, 1, 0)), 'R': T @ Vector((-0.3, 1, 0))}
        look = Vector((0, -1, -0.12)); head_up = Vector((0, 0, 1))
        ball = None
    else:
        st = K['hip_w'] * G['stance']
        drop = K['thigh'] * G.get('knee', 0.12)
        alpha = G.get('tilt', 30)
        pel0 = Vector((0, K['sh_z'] * math.sin(math.radians(alpha)) * 0.38, K['hip_z'] - drop))
        sh0 = shoulders(pel0, torso_m(alpha, G.get('side', -6), 0))
        # address: the lead arm hangs from the lead shoulder to the middle of the body; the club runs from
        # those hands down to the ground (its lie is tilted to fit), and the ball sits against the face
        sw_ = K['sw']; hang = reach * G.get('arm', 0.93)
        fwd = 0.05 + push + G.get('push', 0.0)     # hands hang a little in front of the chest (more for round bodies)
        hz = math.sqrt(max(0.01, hang * hang - (sw_ - 0.03) ** 2 - fwd ** 2))
        Hd = sh0[0] + Vector((-(sw_ - 0.03), -fwd, -hz))
        Lg = Ls - 0.05 * K.get('club_k', 1)
        lie_need = math.asin(min(0.97, Hd.z / Lg))
        hosel0 = Vector((Hd.x - 0.02, Hd.y - Lg * math.cos(lie_need), 0.0))
        C0 = Matrix.Translation(hosel0) @ Matrix.Rotation(lie_need - club['lie'], 4, 'X')
        H_lead0 = C0 @ grip_lead
        ball = C0 @ (club['face'] + Vector((BALL_R + 0.004, 0, 0))); ball.z = BALL_R
        info['ball_d'] = round(-ball.y, 3); info['lie'] = round(math.degrees(lie_need), 1)
        info['alpha'] = alpha
        ctr = (sh0[0] + sh0[1]) / 2
        feet = [(Vector((st, 0.03, K['ankle_h'])), 16, 0), (Vector((-st, 0.03, K['ankle_h'])), -6, 0)]
        sp_ = (ctr - ball).normalized()                     # swing plane: holds the target line and runs ball -> shoulders
        n = Vector((1, 0, 0)).cross(sp_).normalized()
        def rot_about(axis, ang, c):
            R = Matrix.Rotation(math.radians(ang), 4, axis)
            return Matrix.Translation(c) @ R @ Matrix.Translation(-c)
        # pick the rotation sign that takes the hands away from the target (-X) on the backswing
        sgn = 1 if (rot_about(n, 10, ctr) @ H_lead0).x < H_lead0.x else -1
        side0 = G.get('side', -6)
        def kparams(pz, ad):
            """The swing key pose `pz` as numbers that can be blended (see 'path' below): body turn, hip shift,
            hands' arc up the swing plane, wrist hinge, shaft lean, lift, feet, and the elbow poles (torso frame)."""
            ad = ad or {}; pv_ = ad.get('pole', 0); op = ad.get('open', 0)
            k = dict(yaw=0.0, pyaw=0.0, pel=pel0.copy(), side=side0, arc=0.0, hinge=0.0, keepn=1.0, lean=0.0, lift=0.0,
                     push=ad.get('push', 0.0),
                     feet=[(Vector((st, 0.03, K['ankle_h'])), 16, 0), (Vector((-st, 0.03, K['ankle_h'])), -6, 0)])
            pl = [{'L': Vector((0.5, 1.0, -0.4)), 'R': Vector((-0.5, 1.0, -0.4))},
                  {'L': Vector((1.0, 0.6, -0.3)), 'R': Vector((-1.0, 0.6, -0.3))},      # elbows out
                  {'L': Vector((0.8, 0.2, -1.0)), 'R': Vector((-0.8, 0.2, -1.0))},      # elbows down-out
                  {'L': Vector((1.0, 0.2, -0.2)), 'R': Vector((-1.0, 0.2, -0.2))}][pv_]  # elbows wide (round bodies)
            pl = {s: v.copy() for s, v in pl.items()}
            world = {}
            if pz == 'top':
                still = G.get('top_poles') == 'address'   # short strokes: elbows stay as at address
                k.update(yaw=G.get('turn', -80), pyaw=G.get('turn', -80) * 0.5, side=side0 + 4, keepn=0.0,
                         arc=sgn * G.get('top_arc', 100), hinge=sgn * G.get('hinge', 80), lift=ad.get('lift', 0.0) + G.get('lift', 0.0))
                k['pel'] = pel0 + Vector((-0.03, 0, 0.01))
                k['feet'][0] = (k['feet'][0][0], 16, 12)    # lead heel lifts a little
                # trail elbow folds and points at the ground; the lead arm stays long across the chest
                if not still:
                    world['R'] = [Vector((0.2, 0.4, -1)), Vector((-0.4, 0.6, -1)), Vector((0.5, 0.0, -1)), Vector((-0.8, 0.3, -0.6))][pv_]
                    pl['L'] = [Vector((0.4, 1.0, -0.2)), Vector((0.2, -0.3, -1.0)), Vector((0.8, 0.4, -0.6)), Vector((0.6, 0.6, 0.4))][pv_].copy()
            elif pz == 'finish':   # follow-through: the mirror of the top, hands up past the lead shoulder
                sh_ = G.get('imp_shift', 0.07)
                th = G.get('fin_arc', G.get('top_arc', 100))
                k.update(yaw=G.get('fin_turn', 95), pyaw=G.get('fin_turn', 95) * 0.6, side=side0 - G.get('fin_side', 10), keepn=0.0,
                         arc=-sgn * th, hinge=-sgn * G.get('fin_hinge', G.get('hinge', 80) * 0.6), lift=ad.get('lift', 0.0) + G.get('fin_lift', 0.0))
                k['pel'] = pel0 + Vector((sh_ * 1.2, -0.01, 0.03))
                if G.get('fin_heel', True):
                    k['feet'][1] = (Vector((-st + 0.08, -0.04, K['ankle_h'])), 20, 38)   # trail foot up on its toe
                # lead elbow folds and points at the ground; the trail arm reaches across
                world['L'] = [Vector((-0.2, 0.4, -1)), Vector((0.4, 0.6, -1)), Vector((-0.5, 0.0, -1)), Vector((0.8, 0.3, -0.6))][pv_]
                pl['R'] = [Vector((-0.4, 1.0, -0.2)), Vector((-0.2, -0.3, -1.0)), Vector((-0.8, 0.4, -0.6)), Vector((-0.6, 0.6, 0.4))][pv_].copy()
            elif pz == 'impact':
                sh_ = G.get('imp_shift', 0.07)
                k.update(yaw=G.get('imp_turn', 18) + op, pyaw=G.get('imp_pyaw', 42) + op * 0.5, side=side0 - 6 * sh_ / 0.07,
                         lean=-sgn * 6)   # shaft leans toward the target, head stays on the ball
                k['pel'] = pel0 + Vector((sh_, -0.01, 0.02 * sh_ / 0.07))
                if G.get('imp_heel', True):
                    k['feet'][1] = (Vector((-st + 0.07, -0.03, K['ankle_h'])), 10, 26)   # trail heel up, knee kicks in
            # world-fixed poles -> this pose's torso frame, so they can be blended between poses
            Tk = torso_m(alpha, k['side'], k['yaw'])
            for s_, v in world.items(): pl[s_] = Tk.transposed() @ v
            k['poles'] = {s_: v.normalized() for s_, v in pl.items()}
            return k
        if pose == 'path':
            # an in-between of the swing: key poses a and b blended at f (their numbers, not their part matrices,
            # so the hands swing round the plane and the body turns, instead of the arms cutting through the body)
            pa, aa, pb, ab, f = adj['path']
            ka, kb = kparams(pa, aa), kparams(pb, ab)
            mix = lambda x, y: x + (y - x) * f
            kp = {key: mix(ka[key], kb[key]) for key in ('yaw', 'pyaw', 'side', 'arc', 'hinge', 'keepn', 'lean', 'lift')}
            kp['pel'] = ka['pel'].lerp(kb['pel'], f)
            kp['feet'] = [(fa[0].lerp(fb[0], f), mix(fa[1], fb[1]), mix(fa[2], fb[2])) for fa, fb in zip(ka['feet'], kb['feet'])]
            # elbow directions turn on the sphere (a plain lerp of two far-apart directions passes near zero and
            # the elbow flips through the body)
            def turn(u, v, t): return Quaternion().slerp(u.rotation_difference(v), t) @ u
            kp['poles'] = {s_: turn(ka['poles'][s_], kb['poles'][s_], f) for s_ in 'LR'}
            wide = adj.get('wide', 0.0)
            if wide:   # turn the elbows toward the elbows-wide set (pole 3) to keep them off a round body
                kw = {s_: turn(kparams(pa, dict(aa, pole=3))['poles'][s_], kparams(pb, dict(ab, pole=3))['poles'][s_], f) for s_ in 'LR'}
                kp['poles'] = {s_: turn(kp['poles'][s_], kw[s_], wide) for s_ in 'LR'}
            kp['lift'] += adj.get('lift_x', 0.0)
        else:
            kp = kparams(pose, adj)
        yaw, pyaw, side, pel, feet = kp['yaw'], kp['pyaw'], kp['side'], kp['pel'], kp['feet']
        # hands swing up (top) or through (finish) the plane by `arc`; the club turns with them plus the wrist hinge
        d = H_lead0 - ctr; dn = n * d.dot(n); d_in = d - dn
        Ht = ctr + Matrix.Rotation(math.radians(kp['arc']), 3, n) @ d_in + dn * kp['keepn']
        if kp['lift']:   # lift the hands up and out, away from the turned chest
            out_ = Ht - pel0; out_.z = 0; out_.normalize()
            Ht = Ht + out_ * kp['lift'] + Vector((0, 0, kp['lift'] * 0.6))
        Rc = Matrix.Rotation(math.radians(kp['arc'] + kp['hinge']), 4, n)
        Cm = Matrix.Translation(Ht) @ Rc @ Matrix.Translation(-H_lead0) @ rot_about(n, kp['lean'], C0 @ club['face']) @ C0
        T = torso_m(alpha, side, yaw); P = Rz(pyaw) @ Rx(alpha * 0.35)
        shL, shR = shoulders(pel, T)
        hands = {'L': Cm @ grip_lead, 'R': Cm @ grip_trail}
        # keep the hands on the club: if a hand is out of reach, slide the club toward the shoulders
        for _ in range(6):
            dl = (hands['L'] - shL).length / (reach + K['hand'] * 0.4); dr = (hands['R'] - shR).length / (reach + K['hand'] * 0.4)
            worst = max(dl, dr)
            if worst <= 0.99: break
            sh = shL if dl >= dr else shR; hk = 'L' if dl >= dr else 'R'
            mv = (sh - hands[hk]) * (1 - 0.985 / worst)
            Cm = Matrix.Translation(mv) @ Cm; hands = {'L': Cm @ grip_lead, 'R': Cm @ grip_trail}
            info['warn'].append(f'{pose}: slid club {mv.length*100:.1f} cm to keep hands on')
        poles = {s_: T @ v for s_, v in kp['poles'].items()}
        look = (ball - (pel + T @ Vector((0, 0, K['neck_z'] + 0.12)))); look.z *= 0.85
        head_up = T @ Vector((0, 0, 1))
    info['ball'] = ball
    info['club_m'] = Cm
    # torso, pelvis, head
    out['pelvis'] = M4(P, pel)
    out['torso'] = M4(T, pel)
    neck = pel + T @ Vector((0, 0, K['neck_z']))
    lk = Vector(look).normalized()
    out['head'] = M4(look_frame(lk.lerp(T @ Vector((0, -1, 0)), 0.4), head_up.lerp(Vector((0, 0, 1)), 0.5)), neck)
    # legs
    for (sx, side_n), (ank, fyaw, fpitch) in zip(((1, 'L'), (-1, 'R')), feet):
        hip = pel + P @ Vector((sx * K['hip_w'], 0, 0))
        ank = ank.copy()
        if fpitch: ank.z += K['foot_len'] * 0.55 * math.sin(math.radians(fpitch)); ank.y -= K['foot_len'] * 0.25 * (1 - math.cos(math.radians(fpitch)))
        fwd = Rz(fyaw) @ Vector((0, -1, 0))
        knee, ank2, r = two_bone(hip, ank, K['thigh'], K['shin'], fwd + Vector((sx * 0.15, 0, 0)))
        if r > 1.0: info['warn'].append(f'{pose}: leg {side_n} stretched {r:.3f}')
        out[f'thigh_{side_n}'] = M4(frame(knee - hip, fwd), hip)
        out[f'shin_{side_n}'] = M4(frame(ank2 - knee, fwd), knee)
        out[f'foot_{side_n}'] = M4(Rz(fyaw) @ Rx(fpitch), ank2)
    # arms
    tf = T @ Vector((0, -1, 0))
    for sx, sn, sh in ((1, 'L', shL), (-1, 'R', shR)):
        target = hands[sn]
        if target is None:   # relaxed hanging arm
            wrist_t = sh + T @ Vector((sx * (K.get('arm_out', 0.07) + adj.get('out', 0.0)), -0.03, -reach * 0.96))
            pole = T @ Vector((sx * 0.2, 1, 0))
        else:
            wrist_t = target + (sh - target).normalized() * K['hand'] * 0.5
            pole = poles[sn]
        elbow, wrist, r = two_bone(sh, wrist_t, K['upper'], K['fore'], pole)
        if r > 1.0: info['warn'].append(f'{pose}: arm {sn} short by {(r-1)*reach*100:.1f} cm')
        out[f'upperarm_{sn}'] = M4(frame(elbow - sh, tf), sh)
        out[f'forearm_{sn}'] = M4(frame(wrist - elbow, tf), elbow)
        hd = (target - wrist) if target is not None else (wrist - elbow)
        hfront = tf if target is None else (Cm.to_3x3() @ Vector((1, 0, 0))) * (-1 if sn == 'L' else 1)
        out[f'hand_{sn}'] = M4(frame(hd, hfront), wrist)
    out['club'] = Cm
    return out, info

# ───────── instances ─────────
def place(ch, pose, club, loc=(0, 0, 0), yaw=0.0, name='golfer', coll=None, with_ball=False):
    coll = coll or bpy.context.scene.collection
    mats, info = solve_clear(ch, pose, club)
    root = bpy.data.objects.new(name, None); coll.objects.link(root)
    for part, M in mats.items():
        me = club['mesh'] if part == 'club' else ch['parts'].get(part)
        if me is None: continue
        ob = bpy.data.objects.new(f'{name}_{part}', me); coll.objects.link(ob)
        ob.parent = root; ob.matrix_parent_inverse = Matrix(); ob.matrix_basis = M
    root.location = loc; root.rotation_euler = (0, 0, math.radians(yaw))
    if with_ball and info['ball'] is not None:
        b = ball(Vector((0, 0, 0)), coll); b.parent = root; b.location = info['ball']
    for w in info['warn']: print('WARN', name, w)
    return root, info

def ball(loc, coll=None):
    coll = coll or bpy.context.scene.collection
    me = bpy.data.meshes.new('ball'); bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=BALL_R); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.materials.append(hmat('#FFFFFF', rough=0.35, spec=0.5))
    ob = bpy.data.objects.new('ball', me); coll.objects.link(ob); ob.location = loc
    return ob

def character_tris(ch, club):
    return sum(tris_of(me) for me in ch['parts'].values() if me is not None) + tris_of(club['mesh'])

# ───────── studio set ─────────
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear(); C._MATS.clear()

def studio(bg='#E7D6BC', sun_az=-145, sun_el=40, energy=3.6):
    sc = bpy.context.scene
    # cyclorama: floor sweeping up into a back wall
    mb = MB('cyc'); prof = [(-30, 0)]
    R, y0 = 3.0, 2.5
    for k in range(13):
        a = k / 12 * math.pi / 2
        prof.append((y0 + math.sin(a) * R, R - math.cos(a) * R))
    prof.append((y0 + R, 20))
    bm = mb.bm; m = hmat(bg, rough=1.0, spec=0.1); mb.slot(m)
    rows = [[bm.verts.new((x, y, z)) for (y, z) in prof] for x in (-40, 40)]
    for i in range(len(prof) - 1):
        f = bm.faces.new([rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]]); f.material_index = 0
    me = mb.finish()
    for p in me.polygons: p.use_smooth = True
    cyc = bpy.data.objects.new('cyc', me); sc.collection.objects.link(cyc)
    sun, d = C.add_sun(elev_deg=sun_el, azim_deg=sun_az, energy=energy)
    sun.data.angle = math.radians(6)
    w = bpy.data.worlds.new('studio'); sc.world = w; w.use_nodes = True
    bgn = w.node_tree.nodes['Background']; bgn.inputs['Color'].default_value = (*C.lin('#BFCFE0'), 1); bgn.inputs['Strength'].default_value = 0.85
    # warm rim from behind
    bpy.ops.object.light_add(type='AREA', location=(2, 6, 4)); rim = bpy.context.object
    rim.data.energy = 250; rim.data.size = 4; rim.data.color = C.lin('#FFE6C8')
    C.look_at(rim, (1.5, 0, 1))
    return cyc

def camera(loc, at, lens=50, ortho=None):
    sc = bpy.context.scene
    bpy.ops.object.camera_add(location=loc); cam = bpy.context.object; sc.camera = cam
    C.look_at(cam, at); cam.data.clip_start = 0.05; cam.data.clip_end = 500
    if ortho: cam.data.type = 'ORTHO'; cam.data.ortho_scale = ortho
    else: cam.data.lens = lens
    return cam

def render(path, samples=32, res=(1600, 900)):
    C.setup_render(path, samples=samples, res=res)
    bpy.context.scene.render.film_transparent = False
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path)

def label(txt, loc, size=0.1, col='#6A5642', align='CENTER', rot=(90, 0, 0)):
    cu = bpy.data.curves.new('lbl', 'FONT'); cu.body = txt; cu.size = size; cu.align_x = align
    ob = bpy.data.objects.new('lbl', cu); bpy.context.scene.collection.objects.link(ob)
    ob.location = loc; ob.rotation_euler = [math.radians(a) for a in rot]
    cu.materials.append(hmat(col, rough=1.0, spec=0.0))
    return ob

def bar(loc, size, col='#6A5642'):
    me = MB('bar'); me.box(hmat(col, rough=1.0, spec=0.0), size); ob = bpy.data.objects.new('bar', me.finish())
    bpy.context.scene.collection.objects.link(ob); ob.location = loc; return ob

def height_scale(x, x_end, y=0.25, char_h=None, top=2.0):
    """Ruler post with ticks every 0.25 m, a line across at 1.75 m (the greybox golfer) and the concept's height."""
    ink = '#6A5642'
    bar((x, y, top / 2), (0.025, 0.02, top), ink)
    for k in range(int(top / 0.25) + 1):
        z = k * 0.25; big = k % 2 == 0
        bar((x - (0.05 if big else 0.03), y, z), (0.1 if big else 0.06, 0.02, 0.012), ink)
        if big and k: label(f'{z:.1f}', (x - 0.12, y, z - 0.035), 0.1, ink, 'RIGHT')
    # 1.75 m reference line (dashed)
    xs = x + 0.06
    while xs < x_end:
        bar((xs + 0.05, y, 1.75), (0.1, 0.012, 0.01), '#8E7A62'); xs += 0.18
    label('1.75 m greybox', (x - 0.12, y, 1.75 - 0.03), 0.08, '#8E7A62', 'RIGHT')
    if char_h and abs(char_h - 1.75) > 0.012:
        xs = x + 0.06
        while xs < x_end:
            bar((xs + 0.05, y, char_h), (0.1, 0.012, 0.01), '#C0612E'); xs += 0.18
        lz = char_h - 0.03 + (0.07 if 0 < char_h - 1.75 < 0.08 else (-0.07 if -0.08 < char_h - 1.75 <= 0 else 0))
        label(f'{char_h:.2f} m', (x - 0.12, y, lz), 0.1, '#C0612E', 'RIGHT')

def top_height(root):
    zs = []
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in root.children:
        if ob.type != 'MESH' or ob.name.endswith('_club'): continue
        for v in ob.data.vertices: zs.append((ob.matrix_world @ v.co).z)
    return max(zs) - root.matrix_world.translation.z

# ───────── intersection check: arms / hands / club against the body ─────────
from mathutils.bvhtree import BVHTree
BODY_PARTS = ('torso', 'pelvis', 'head')
LIMB_PARTS = ('upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R', 'club')

def _world_bvh(me, M):
    vs = [M @ v.co for v in me.vertices]
    return BVHTree.FromPolygons(vs, [tuple(p.vertices) for p in me.polygons])

_RAYS = [Vector(d).normalized() for d in ((0.0123, 0.0071, 1), (0.71, -0.7, 0.05), (-0.6, -0.79, -0.1))]

def _inside(bvh, p):
    """Odd number of crossings of the body shell along at least 2 of 3 rays. (The earlier test also required the
    nearest face's normal to point away from the point; some bodies have faces wound inward - Brock's belly - and
    that hid an arm 11 cm inside the torso.)"""
    votes = 0
    for r in _RAYS:
        hits, o = 0, p.copy()
        for _ in range(40):
            h = bvh.ray_cast(o, r)
            if h[0] is None: break
            hits += 1; o = h[0] + r * 1e-4
        votes += hits % 2
    return votes >= 2

def penetration(ch, mats, club, detail=False):
    """Deepest point (metres) of any arm, hand or club vertex inside the torso, pelvis or head: inside by ray parity
    (_inside), depth = distance to the nearest body surface. Vertices within the shoulder-ball radius of the
    shoulder joint are skipped (the shoulder is meant to sit in the torso). Same test as the game-side check
    features/A1-art-pass/swing-clearance.mjs."""
    bodies = []
    for p in BODY_PARTS:
        if ch['parts'].get(p) is None: continue
        vs = [mats[p] @ v.co for v in ch['parts'][p].vertices]
        lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
        hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
        bodies.append((BVHTree.FromPolygons(vs, [tuple(q.vertices) for q in ch['parts'][p].polygons]), p, lo, hi))
    sh = {s: mats[f'upperarm_{s}'].translation for s in 'LR'}
    skip_r = ch['skel'].get('shoulder_skip', 0.12)
    worst, where = 0.0, ''
    for part in LIMB_PARTS:
        me = club['mesh'] if part == 'club' else ch['parts'][part]
        M = mats[part]
        for v in me.vertices:
            p = M @ v.co
            if part.startswith('upperarm') and (p - sh[part[-1]]).length < skip_r: continue
            for bvh, bname, lo, hi in bodies:
                if not (lo.x <= p.x <= hi.x and lo.y <= p.y <= hi.y and lo.z <= p.z <= hi.z): continue
                if not _inside(bvh, p): continue
                loc, nrm, _, dist = bvh.find_nearest(p)
                if loc is not None and dist > worst: worst, where = dist, f'{part} in {bname}'
    return (worst, where) if detail else worst

def solve_clear(ch, pose, club, tol=0.004):
    """solve() then nudge the pose (hands forward at address/impact, hands up-and-out at the top, elbow direction)
    until no arm, hand or club point is inside the torso/pelvis/head. Returns the clearest result found."""
    mats, info = solve(ch, pose, club)
    d0 = penetration(ch, mats, club); best = (d0, mats, info, {})
    info['pen_before'] = d0
    if d0 > tol:
        steps = [k * 0.025 for k in range(1, 21)]
        key = {'top': 'lift', 'finish': 'lift', 'stand': 'out'}.get(pose, 'push')
        opens = (0, 10, 20) if pose == 'impact' else (0,)
        tries = 0
        # elbows-wide (pole 3) only after everything else failed, so poses the old search cleared stay the same
        for pvs in ((0, 1, 2), (3,) if pose != 'stand' else ()):
          if best[0] <= (tol if pvs != (3,) else 0.012): break
          for amt in [0.0] + steps:
            for op in opens:
              for pv in pvs:
                if amt == 0 and pv == 0 and op == 0: continue
                a = {key: amt * (0.5 if key == 'out' else 1), 'pole': pv, 'open': op}
                m2, i2 = solve(ch, pose, club, a); d = penetration(ch, m2, club); tries += 1
                if d < best[0] - 1e-4: best = (d, m2, i2, a)
                if d <= tol: break
              if best[0] <= tol: break
            if best[0] <= tol: break
        best[2]['tries'] = tries
    d, mats, info, a = best
    info['pen_after'] = d; info['pen_before'] = d0; info['adj'] = a
    return mats, info
