# Game export for the four golfers (feature A1 art pass).
# Run: Blender -b --python export_game.py -- [G1 G2 G3 G4]
# Writes core/art/assets/golfers/<id>.glb + <id>.json:
#   - every body part is its own node (origin at its joint) under one root, plus a 'club' node (driver mesh)
#     and two unanimated nodes 'club_putter' / 'club_chipper' whose meshes the game swaps onto 'club'
#   - ONE animation 'poses' keyed per part: for each club (driver, chipper, putter) address / top / impact /
#     finish (follow-through), STEPS frames apart, with every frame between address -> top and impact -> finish
#     solved too (swing_path: the hands go round the swing plane while the body turns; keying only the four poses
#     let each part slide in a straight line between them and the arms went through the body), then stand, a
#     walk loop and a run loop. The game samples it at the times in the
#     .json (the swing is driven by the shot's power, so it is not played as a clip)
#   - player colour: parts are built with the sentinel colour #FF00FE; the game re-tints every material whose
#     name carries a shade of it (g_<hex>_...), so any of the 8 player colours works without re-exporting
#   - .json: clip times, the ball centre and the club face at impact per club (glTF space, metres), stance
#     distance, height, arm/body penetration per pose (the glib intersection check)
import bpy, sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glib as L, concepts
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
IDS = argv or ['G1', 'G2', 'G3', 'G4']
SENTINEL = '#FF00FE'
OUT = os.path.normpath(os.path.join(L.GOLFERS, '..', '..', 'core', 'art', 'assets', 'golfers')); os.makedirs(OUT, exist_ok=True)   # served by the game
FPS = 30
CLUBS = ('driver', 'chipper', 'putter')
SWING = ('address', 'top', 'impact', 'finish')

def gl(v): return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]   # Blender (+Z up) -> glTF (+Y up)

def setup_clubs(ch):
    K = ch['skel']; d = ch['clubs']['driver']; G = ch['golf']
    k = K.get('club_k', 1.0)
    # chipper: a shorter, more upright club with a small steel head (built like the driver, then renamed)
    ch_ = L.make_club('driver', d['length'] * 0.9, math.degrees(d['lie']) + 3, scale=0.85 * k, name=f"{ch['id']}_chipper", head_hex='#B9B2A5')
    ch_['kind'] = 'chipper'; ch['clubs']['chipper'] = ch_
    g = dict(G['driver']); g.update(stance=G['driver']['stance'] * 0.72, turn=-62, top_arc=100, hinge=85, fin_arc=105, fin_turn=80,
                                    tilt=G['driver'].get('tilt', 30) + 4)
    G['chipper'] = g
    # impact: a gentler hip slide and turn than the concept poses, so the hands still reach the club and the
    # club head comes back to the address spot (the ball); 'arm' a touch shorter gives the arms some slack
    for c in ('driver', 'chipper'):
        G[c].update(imp_shift=0.035, imp_turn=8, imp_pyaw=22, arm=G[c].get('arm', 0.93) - 0.03)
    # putter: a short pendulum stroke, no body turn, no heel lift
    p = G['putter']
    p.update(turn=-10, top_arc=26, hinge=4, imp_turn=3, imp_pyaw=3, imp_shift=0.008, imp_heel=False,
             fin_turn=10, fin_arc=30, fin_hinge=2, fin_side=0, fin_heel=False)
    if ch['id'] == 'G2':
        # Puddle's arms are short for its round body: with the full swing of the others its elbows and forearms
        # went 3-6 cm into the body at the top and the finish (and the solver's hand lift could not clear them).
        # A more compact swing: a bit more body turn, a shorter arc and less wrist hinge, a lower finish.
        G['driver'].update(turn=-90, top_arc=105, hinge=90, fin_turn=60, fin_arc=75, fin_hinge=-10)
        G['chipper'].update(turn=-80, fin_turn=60, fin_arc=75, fin_hinge=-10)
        p.update(fin_arc=20, fin_turn=20, turn=-20, top_poles='address')

def solve_keep(ch, pose, club, base):
    """Like glib.solve_clear, but keeps the address 'push' so the club comes back to the same ball spot:
    only the elbow direction, the lift at the top/finish and the opening at impact are searched."""
    best = None
    lifts = [0.0] + [k * 0.025 for k in range(1, 13)] if pose in ('top', 'finish') else [0.0]
    opens = (0, 8, 16) if pose == 'impact' else (0,)
    for lf in lifts:
        for op in opens:
            for pv in (0, 1, 2, 3):
                a = dict(base, lift=lf, open=op, pole=pv)
                m, i = L.solve(ch, pose, club, a)
                d = L.penetration(ch, m, club)
                slide = sum(1 for w in i['warn'] if 'slid' in w)
                score = d + 0.0005 * slide
                if best is None or score < best[0] - 1e-5: best = (score, m, i, d, a)
            if best[3] <= 0.004: break
        if best[3] <= 0.004: break
    _, m, i, d, a = best
    i['pen_after'] = d; i['adj'] = a
    return m, i

STEPS = 20   # frames between two key poses (the clip keys every frame in between)

def swing_path(ch, club, pa, aa, pb, ab, shift_a=None, tol=0.012):
    """The STEPS-1 in-between poses from key pose pa (solver adjustments aa) to pb (ab): glib.solve 'path' with
    the key poses' numbers blended, so the hands go round the swing plane and the body turns with them. Where an
    in-between still has an arm in the body it is moved out by a per-frame state (hand lift, elbows-wide amount,
    hands pushed out or pulled in), chosen along the whole path so it changes smoothly and is zero at the key
    poses. shift_a: the whole-pose shift of key pose a (impact), faded out along the path.
    Returns [(mats, penetration)]."""
    fs = [i / STEPS for i in range(1, STEPS)]
    lifts = [k * 0.02 for k in range(0, 16)]
    def pose_at(f, st):
        lx, wd, px = st
        push = aa.get('push', 0.0) + (ab.get('push', 0.0) - aa.get('push', 0.0)) * f + px
        m, _ = L.solve(ch, 'path', club, {'path': (pa, aa, pb, ab, f), 'push': push, 'lift_x': lx, 'wide': wd})
        if shift_a is not None:
            m = {k: Matrix.Translation(shift_a * (1 - f)) @ M for k, M in m.items()}
        return m
    states, pen = [], [[] for _ in fs]
    def add(extra):
        states.extend(extra)
        for i, f in enumerate(fs): pen[i].extend(L.penetration(ch, pose_at(f, st), club) for st in extra)
    # per frame change limits: lift MAX_STEP, wide 0.25, push 0.2
    MAX_STEP = 0.05
    ok = lambda s, t: abs(s[0] - t[0]) <= MAX_STEP + 1e-9 and abs(s[1] - t[1]) <= 0.25 + 1e-9 and abs(s[2] - t[2]) <= 0.2 + 1e-9
    cost = lambda d, st: max(0.0, d - tol) * 1000 + d * 20 + st[0] * 2 + st[1] * 0.5 + abs(st[2]) * 3
    zero = (0.0, 0.0, 0.0)
    def plan():
        """dynamic programming over the frames: as little arm-in-body as possible, then as little adjustment and
        as little change from frame to frame as possible"""
        n_ = len(states)
        best = [cost(pen[0][j], states[j]) if ok(states[j], zero) else 1e9 for j in range(n_)]
        back = []
        for i in range(1, len(fs)):
            nb, bk = [], []
            for j in range(n_):
                c = min((best[k] + abs(states[j][0] - states[k][0]) * 5 + abs(states[j][1] - states[k][1]) + abs(states[j][2] - states[k][2]) * 5, k)
                        for k in range(n_) if ok(states[j], states[k]))
                nb.append(c[0] + cost(pen[i][j], states[j])); bk.append(c[1])
            best, back = nb, back + [bk]
        j = min((best[j] + (0 if ok(states[j], zero) else 1e9), j) for j in range(n_))[1]
        idx = [j]
        for bk in reversed(back): j = bk[j]; idx.append(j)
        idx.reverse()
        return [states[j] for j in idx], max(pen[i][j] for i, j in enumerate(idx))
    # widen the search only while the plan still leaves an arm in the body
    stages = [[(lx, 0.0, 0.0) for lx in lifts],
              [(lx, wd, 0.0) for wd in (0.25, 0.5, 0.75, 1.0) for lx in lifts],
              [(lx, wd, px) for px in (-0.2, -0.15, -0.1, -0.05, 0.05, 0.1, 0.15) for wd in (0.0, 0.25, 0.5, 0.75, 1.0) for lx in lifts[::2]]]
    for stage in stages:
        add(stage)
        chosen, worst = plan()
        if worst <= tol: break
    out = []
    for f, x in zip(fs, chosen):
        m = pose_at(f, x)
        d, where = L.penetration(ch, m, club, detail=True)
        if d > tol: print('PATH-DEEP', ch['id'], club['kind'], pa, pb, f, round(d * 100, 1), where)
        out.append((m, d))
    print('PATH', ch['id'], club['kind'], pa, '->', pb, 'lift/wide/push', [(round(x, 3), w, e) for x, w, e in chosen], 'pen cm', [round(d * 100, 1) for _, d in out])
    return out

def mats_to_lrs(M):
    loc, rot, sc = M.decompose()
    return loc, rot

def walk_pose(base, ch, phase, amp_leg, amp_knee, amp_arm, lean):
    """FK on top of the standing pose: legs and arms swing about the hip / shoulder (character X axis)."""
    out = {k: v.copy() for k, v in base.items()}
    def rot_about(M, pivot, ang):
        return Matrix.Translation(pivot) @ Matrix.Rotation(ang, 4, 'X') @ Matrix.Translation(-pivot) @ M
    for side, sgn in (('L', 1), ('R', -1)):
        s = math.sin(phase) * sgn                     # +: this leg forward
        hip = base[f'thigh_{side}'].translation
        a = -amp_leg * s                              # rotation about +X: negative swings the foot forward (-Y)
        bend = amp_knee * max(0.0, math.sin(phase + (0 if sgn > 0 else math.pi) - 0.9))  # knee bends while the leg swings through
        for part in (f'thigh_{side}', f'shin_{side}', f'foot_{side}'):
            out[part] = rot_about(base[part], hip, a)
        knee = out[f'shin_{side}'].translation
        for part in (f'shin_{side}', f'foot_{side}'):
            out[part] = rot_about(out[part], knee, bend)
        # arms swing opposite to the legs
        sh = base[f'upperarm_{side}'].translation
        aa = amp_arm * s
        for part in (f'upperarm_{side}', f'forearm_{side}', f'hand_{side}') + (('club',) if side == 'R' else ()):
            out[part] = rot_about(base[part], sh, aa)
    if lean:
        pel = base['pelvis'].translation
        for part in out:
            if part.startswith(('torso', 'head', 'upperarm', 'forearm', 'hand', 'club')):
                out[part] = Matrix.Translation(pel) @ Matrix.Rotation(-lean, 4, 'X') @ Matrix.Translation(-pel) @ out[part]
    return out

def export(gid):
    L.reset()
    ch = concepts.BUILD[gid](SENTINEL)
    setup_clubs(ch)
    sc = bpy.context.scene; sc.render.fps = FPS
    coll = sc.collection
    root = bpy.data.objects.new(f"{gid}", None); coll.objects.link(root)
    parts = [k for k, me in ch['parts'].items() if me is not None] + ['club']
    obs = {}
    for part in parts:
        me = ch['clubs']['driver']['mesh'] if part == 'club' else ch['parts'][part]
        ob = bpy.data.objects.new(part, me); coll.objects.link(ob); ob.parent = root
        ob.rotation_mode = 'QUATERNION'; obs[part] = ob
    for cl in ('putter', 'chipper'):
        ob = bpy.data.objects.new(f'club_{cl}', ch['clubs'][cl]['mesh']); coll.objects.link(ob); ob.parent = root
        ob.location = (0, 0, -50)   # parked out of sight; the game only borrows the mesh
    info = {'id': gid, 'name': ch['name'], 'fps': FPS, 'clubs': {}, 'clips': {}, 'penetration': {}}
    frame = 0
    def key(mats, f):
        for part, ob in obs.items():
            loc, rot = mats_to_lrs(mats[part])
            ob.location = loc; ob.rotation_quaternion = rot
            ob.keyframe_insert('location', frame=f); ob.keyframe_insert('rotation_quaternion', frame=f)
    for cl in CLUBS:
        club = ch['clubs'][cl]
        ci = {}
        keyed = {}
        for k, pose in enumerate(SWING):
            if pose == 'impact' and cl == 'putter':
                mats, pi = addr_mats, addr_info       # a putt meets the ball in its address pose
            else:
                mats, pi = L.solve_clear(ch, pose, club)
                if pose in ('top', 'finish') and pi['pen_after'] > 0.012 and addr_info['adj'].get('push'):
                    # still in the body: try again keeping the address hands-forward push (as the swing does)
                    m2, i2 = solve_keep(ch, pose, club, {'push': addr_info['adj']['push']})
                    i2['pen_before'] = pi['pen_before']
                    if i2['pen_after'] < pi['pen_after'] - 1e-4: mats, pi = m2, i2
            if pose == 'address':
                addr_mats, addr_info = mats, pi
                addr_face = mats['club'] @ club['face']
            if pose == 'impact':
                # the clear-of-the-body search can move the club a few cm: shift the whole impact pose so the
                # club face is exactly back on the address spot (the ball); the feet move by the same few cm
                dlt = addr_face - mats['club'] @ club['face']
                mats = {k: Matrix.Translation(dlt) @ M for k, M in mats.items()}
                ci['impactShift'] = round(dlt.length, 4); ci['impactShift_v'] = dlt
            info['penetration'][f'{cl}_{pose}'] = round(pi['pen_after'], 4)
            for w in pi['warn']: print('WARN', gid, cl, w)
            key(mats, frame + k * STEPS)
            keyed[pose] = ('address' if (pose == 'impact' and cl == 'putter') else pose, pi['adj'], ci.get('impactShift_v'))
            ci[pose] = (frame + k * STEPS) / FPS
            if pose == 'impact':
                Cm = mats['club']
                face = Cm @ club['face']
                ballc = Cm @ (club['face'] + Vector((L.BALL_R + 0.004, 0, 0)))
                ci['face'] = gl(face); ci['ball'] = gl(ballc)
                ci['faceLocal'] = gl(club['face'])
            if pose == 'address':
                ci['ballAddress'] = gl(pi['ball']) if pi.get('ball') is not None else None
        # the in-betweens the game samples: the backswing (address -> top, its downswing runs it backwards) and
        # the follow-through (impact -> finish), solved on every frame from the blended key-pose numbers
        for (pa, pb, f0) in (('address', 'top', frame), ('impact', 'finish', frame + 2 * STEPS)):
            (sa, aa, sha), (sb, ab, _) = keyed[pa], keyed[pb]
            for i, (mats, d) in enumerate(swing_path(ch, club, sa, aa, sb, ab, sha), start=1):
                key(mats, f0 + i)
                info['penetration'][f'{cl}_{pa}_{pb}_{i}'] = round(d, 4)
        ci.pop('impactShift_v', None)
        ci['stance'] = round(ci['ball'][2], 3)   # how far in front of the feet the ball sits
        info['clubs'][cl] = ci
        frame += 4 * STEPS
    stand, _ = L.solve_clear(ch, 'stand', ch['clubs']['driver'])
    key(stand, frame); info['clips']['stand'] = frame / FPS; frame += 10
    for name, amp in (('walk', (0.42, 0.55, 0.32, 0.04)), ('run', (0.75, 1.1, 0.7, 0.16))):
        t0 = frame
        for i in range(9):
            key(walk_pose(stand, ch, 2 * math.pi * i / 8, *amp), frame + i * 2)
        info['clips'][name] = [t0 / FPS, (t0 + 16) / FPS]
        frame += 20
    sc.frame_start, sc.frame_end = 0, frame
    for ob in obs.values():
        if ob.animation_data and ob.animation_data.action:
            for fc in ob.animation_data.action.fcurves:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    bpy.context.view_layer.update()
    # height in the stand pose
    key(stand, frame + 5); sc.frame_set(frame + 5)
    zs = [(ob.matrix_world @ v.co).z for p, ob in obs.items() if p != 'club' for v in ob.data.vertices]
    info['height'] = round(max(zs), 3)
    bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True)
    for c in root.children: c.select_set(True)
    path = os.path.join(OUT, f'{gid}.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=False,
                              export_animations=True, export_animation_mode='ACTIVE_ACTIONS', export_force_sampling=True,
                              export_frame_range=False, export_optimize_animation_size=False)
    json.dump(info, open(os.path.join(OUT, f'{gid}.json'), 'w'), indent=1)
    print('EXPORTED', path, 'pen', info['penetration'])

if __name__ == "__main__" or IDS != ["NONE"]:
    for g in IDS:
        if g != "NONE": export(g)
