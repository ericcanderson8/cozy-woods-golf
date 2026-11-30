# Game export for the four golfers (feature A1 art pass).
# Run: Blender -b --python export_game.py -- [G1 G2 G3 G4]
# Writes core/art/assets/golfers/<id>.glb + <id>.json:
#   - every body part is its own node (origin at its joint) under one root, plus a 'club' node (driver mesh)
#     and two unanimated nodes 'club_putter' / 'club_chipper' whose meshes the game swaps onto 'club'
#   - ONE animation 'poses' keyed per part: for each club (driver, chipper, putter) address / top / impact /
#     finish (follow-through), then stand, a walk loop and a run loop. The game samples it at the times in the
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

def solve_keep(ch, pose, club, base):
    """Like glib.solve_clear, but keeps the address 'push' so the club comes back to the same ball spot:
    only the elbow direction, the lift at the top/finish and the opening at impact are searched."""
    best = None
    lifts = [0.0] + [k * 0.025 for k in range(1, 13)] if pose in ('top', 'finish') else [0.0]
    opens = (0, 8, 16) if pose == 'impact' else (0,)
    for lf in lifts:
        for op in opens:
            for pv in (0, 1, 2):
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
        base_adj = {}
        for k, pose in enumerate(SWING):
            if pose == 'impact' and cl == 'putter':
                mats, pi = addr_mats, addr_info       # a putt meets the ball in its address pose
            else:
                mats, pi = L.solve_clear(ch, pose, club)
            if pose == 'address':
                addr_mats, addr_info = mats, pi
                addr_face = mats['club'] @ club['face']
            if pose == 'impact':
                # the clear-of-the-body search can move the club a few cm: shift the whole impact pose so the
                # club face is exactly back on the address spot (the ball); the feet move by the same few cm
                dlt = addr_face - mats['club'] @ club['face']
                mats = {k: Matrix.Translation(dlt) @ M for k, M in mats.items()}
                ci['impactShift'] = round(dlt.length, 4)
            info['penetration'][f'{cl}_{pose}'] = round(pi['pen_after'], 4)
            for w in pi['warn']: print('WARN', gid, cl, w)
            key(mats, frame + k * 10)
            ci[pose] = (frame + k * 10) / FPS
            if pose == 'impact':
                Cm = mats['club']
                face = Cm @ club['face']
                ballc = Cm @ (club['face'] + Vector((L.BALL_R + 0.004, 0, 0)))
                ci['face'] = gl(face); ci['ball'] = gl(ballc)
                ci['faceLocal'] = gl(club['face'])
            if pose == 'address':
                ci['ballAddress'] = gl(pi['ball']) if pi.get('ball') is not None else None
        ci['stance'] = round(ci['ball'][2], 3)   # how far in front of the feet the ball sits
        info['clubs'][cl] = ci
        frame += 40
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

for g in IDS: export(g)
