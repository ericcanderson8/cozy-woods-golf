# In-game views: the golfer on the dressed Cozy Woods hole 1, seen from the game's own address camera
# (golfer-camera.js: 3.6 m behind the ball, 1.9 m up, 0.75 m to the right, looking 7 m down the aim line, 50° vertical FOV).
# Needs golfers/cache/hole1.blend (run build_hole_cache.py first).
# Run: Blender -b --python render_ingame.py -- G1 [tee,green,follow]
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glib as L, concepts
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
GID = argv[0] if argv else 'G1'
VIEWS = (argv[1] if len(argv) > 1 else 'tee,green').split(',')
SAMPLES = int(os.environ.get('SAMPLES', '32'))
OUT = os.path.join(L.GOLFERS, 'renders')
COLS = {'G1': ['blue', 'orange', 'purple'], 'G2': ['orange', 'teal', 'pink'], 'G3': ['purple', 'blue', 'yellow'], 'G4': ['teal', 'orange', 'blue']}[GID]

def open_hole():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(L.GOLFERS, 'cache', 'hole1.blend'))
    L._MATS.clear(); L.C._MATS.clear()

def ground(x, y):
    """Height of the terrain mesh only (not trees or golfers)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ter = bpy.data.objects['terrain'].evaluated_get(dg)
    hit, loc, *_ = ter.ray_cast(Vector((x, y, 60)), Vector((0, 0, -1)))
    return loc.z if hit else 0.0

def hide_ball_near(p, r=0.3):
    for o in bpy.context.scene.objects:
        if o.name.startswith('Sphere') or o.name.startswith('ball'):
            if (o.location.xy - p.xy).length < r: o.hide_render = True

def put(ch, pose, club, anchor, yaw, name, by_ball=True):
    """by_ball: `anchor` is where the ball is (the golfer is placed around it); else where the feet are."""
    mats, info = L.solve(ch, pose, ch['clubs'][club])
    R = Matrix.Rotation(math.radians(yaw), 3, 'Z')
    if by_ball and info['ball'] is not None:
        bl = info['ball']; foot = Vector(anchor) - R @ Vector((bl.x, bl.y, 0))
    else:
        foot = Vector(anchor)
    foot.z = ground(foot.x, foot.y); gz = ground(anchor[0], anchor[1])
    root, info = L.place(ch, pose, ch['clubs'][club], loc=foot, yaw=yaw, name=name, with_ball=by_ball)
    if by_ball and info['ball'] is not None:
        for c in root.children:
            if c.name.startswith('ball'): c.location.z = L.BALL_R + (gz - foot.z)
    return root

def address_cam(ball, aim_deg):
    a = Vector((math.cos(math.radians(aim_deg)), math.sin(math.radians(aim_deg)), 0)); right = Vector((a.y, -a.x, 0))
    loc = ball - a * 3.6 + right * 0.75; loc.z = ball.z + 1.9
    at = ball + a * 7 - right * 0.3; at.z = ball.z + 0.2
    cam = L.camera(loc, at)
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = math.radians(50)
    return cam

for view in VIEWS:
    open_hole()
    chs = [concepts.BUILD[GID](L.PLAYER[c]) for c in COLS]
    if view == 'tee':
        tb = Vector((0.05, 0.0, 0)); tb.z = ground(tb.x, tb.y)
        hide_ball_near(tb)
        put(chs[0], 'address', 'driver', tb, 0, f'{GID}_p1')
        put(chs[1], 'stand', 'driver', (2.1, 3.1, 0), -120, f'{GID}_p2', by_ball=False)
        put(chs[2], 'stand', 'putter', (1.0, -2.7, 0), 125, f'{GID}_p3', by_ball=False)
        address_cam(tb, 0)
    elif view == 'green':
        cup = Vector((41.0, -0.8, 0)); b = Vector((38.9, 0.3, 0)); b.z = ground(b.x, b.y)
        aim = math.degrees(math.atan2(cup.y - b.y, cup.x - b.x))
        put(chs[0], 'address', 'putter', b, aim, f'{GID}_p1')
        put(chs[1], 'stand', 'putter', (41.3, -2.9, 0), 155, f'{GID}_p2', by_ball=False)
        address_cam(b, aim)
    elif view == 'follow':
        # walking up the fairway: the follow camera 5.4 m behind, looking at 2.05 m above the feet
        f = Vector((14.0, 0.6, 0)); f.z = ground(f.x, f.y)
        put(chs[0], 'stand', 'driver', f, 90, f'{GID}_p1', by_ball=False)
        tgt = f + Vector((0, 0, 2.05)); pitch = math.radians(16)
        loc = tgt + Vector((-math.cos(pitch) * 5.4, 0, math.sin(pitch) * 5.4))
        cam = L.camera(loc, tgt + Vector((3, 0, -0.6))); cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = math.radians(50)
    out = os.path.join(OUT, f"{GID}-{ {'tee': 'd', 'green': 'e', 'follow': 'f'}[view] }-ingame-{view}.png")
    L.render(out, SAMPLES)
