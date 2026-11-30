# Studio renders + glb for one golfer concept.
# Run: Blender -b --python render_concept.py -- G1 [turn,poses,colours,glb]   (SAMPLES env, default 32)
import bpy, sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glib as L, concepts
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
GID = argv[0] if argv else 'G1'
SHOTS = (argv[1] if len(argv) > 1 else 'turn,poses,colours,glb').split(',')
SAMPLES = int(os.environ.get('SAMPLES', '32'))
OUT = os.path.join(L.GOLFERS, 'renders'); os.makedirs(OUT, exist_ok=True)
COLOURS = {'G1': ['blue', 'orange', 'purple'], 'G2': ['orange', 'teal', 'pink'], 'G3': ['purple', 'blue', 'yellow'], 'G4': ['teal', 'orange', 'blue']}[GID]
MAIN = COLOURS[0]

def build(colour): return concepts.BUILD[GID](L.PLAYER[colour])

stats = {}
if 'turn' in SHOTS:
    L.reset(); L.studio()
    ch = build(MAIN)
    views = [('front', 0), ('side', 90), ('back', 180), ('three-quarter', -35)]
    sp = 1.15
    roots = []
    for k, (nm, yaw) in enumerate(views):
        r, _ = L.place(ch, 'stand', ch['clubs']['driver'], loc=(k * sp, 0, 0), yaw=yaw, name=f'{GID}_{nm}')
        roots.append(r)
        L.label(nm, (k * sp, 0.0, 1.9), 0.08, '#8E7A62')
    bpy.context.view_layer.update()
    h = L.top_height(roots[0]); stats['height'] = round(h, 3)
    L.ball(Vector((-0.35, -0.25, L.BALL_R)))
    L.label('0.1 m ball', (-0.35, -0.25, 0.1), 0.05, '#8E7A62')
    L.height_scale(-0.75, 3 * sp + 0.55, y=0.3, char_h=h)
    cx = 1.2
    L.camera((cx, -14, 1.6), (cx, 0, 0.9), ortho=5.7)
    L.render(os.path.join(OUT, f'{GID}-a-turnaround.png'), SAMPLES)

if 'poses' in SHOTS:
    L.reset(); L.studio(sun_az=-150, sun_el=45)
    ch = build(MAIN)
    sp = 1.75
    for k, pose in enumerate(L.POSES):
        r, info = L.place(ch, pose, ch['clubs']['driver'], loc=(k * sp, 0, 0), name=f'{GID}_{pose}', with_ball=pose != 'stand')
        if pose == 'address': print('ALPHA', GID, info.get('alpha'), 'ball_d', info.get('ball_d'), 'lie', info.get('lie'))
        L.label({'stand': 'standing', 'address': 'address', 'top': 'top of backswing', 'impact': 'impact'}[pose], (k * sp, -1.45, 0.03), 0.1, '#8E7A62')
    cx = 1.5 * sp
    L.camera((cx + 0.3, -9.9, 1.9), (cx + 0.05, 0, 0.8), lens=50)
    L.render(os.path.join(OUT, f'{GID}-b-poses.png'), SAMPLES)

if 'colours' in SHOTS:
    L.reset(); L.studio(sun_az=-130, sun_el=38)
    sp = 1.05
    for k, col in enumerate(COLOURS):
        ch = build(col)
        pose, club = [('stand', 'putter'), ('address', 'putter'), ('stand', 'driver')][k]
        L.place(ch, pose, ch['clubs'][club], loc=(k * sp * (1.15 if k == 2 else 1), 0.12 * k, 0), yaw=-28 if pose == 'stand' else -60, name=f'{GID}_{col}', with_ball=pose != 'stand')
        L.label(col, (k * sp * (1.15 if k == 2 else 1), -0.62, 0.03), 0.07, '#8E7A62')
    L.camera((1.2 + 1.4, -5.6, 1.75), (1.12, 0.1, 0.62), lens=42)
    L.render(os.path.join(OUT, f'{GID}-c-colours.png'), SAMPLES)

if 'glb' in SHOTS:
    L.reset()
    ch = build(MAIN)
    r, _ = L.place(ch, 'stand', ch['clubs']['driver'], name=f'{GID}_{ch["name"].replace(" ", "")}')
    bpy.context.view_layer.update()
    stats['height'] = round(L.top_height(r), 3)
    stats['tris_driver'] = L.character_tris(ch, ch['clubs']['driver'])
    stats['tris_putter'] = L.character_tris(ch, ch['clubs']['putter'])
    stats['tris_body'] = sum(L.tris_of(m) for m in ch['parts'].values() if m is not None)
    for cl in ('driver', 'putter'):
        stats[f'ball_d_{cl}'] = L.solve_clear(ch, 'address', ch['clubs'][cl])[1]['ball_d']
    # body footprint in the standing pose (club excluded): widest extent across X and Y
    xs, ys = [], []
    for c in r.children:
        if c.type == 'MESH' and not c.name.endswith('_club'):
            for v in c.data.vertices:
                w = c.matrix_world @ v.co; xs.append(w.x); ys.append(w.y)
    stats['width_x'] = round(max(xs) - min(xs), 3); stats['depth_y'] = round(max(ys) - min(ys), 3)
    os.makedirs(os.path.join(L.GOLFERS, 'glb'), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    r.select_set(True)
    for c in r.children: c.select_set(True)
    path = os.path.join(L.GOLFERS, 'glb', f'{GID}-{ch["name"].lower().replace(" ", "-")}.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=True)
    # also the putter on its own (same origin convention as the driver: heel of the sole)
    print('EXPORTED', path)

if stats:
    sp = os.path.join(L.GOLFERS, 'renders', 'stats.json')
    allst = json.load(open(sp)) if os.path.exists(sp) else {}
    allst.setdefault(GID, {}).update(stats); json.dump(allst, open(sp, 'w'), indent=1)
    print('STATS', GID, stats)
