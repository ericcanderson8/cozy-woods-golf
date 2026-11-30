# All four concepts side by side (standing, each in a different player colour) with a height scale.
# Run: Blender -b --python render_lineup.py
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glib as L, concepts
SAMPLES = int(os.environ.get('SAMPLES', '32'))
L.reset(); L.studio(sun_az=-140, sun_el=40)
order = [('G1', 'blue'), ('G2', 'orange'), ('G3', 'purple'), ('G4', 'teal')]
sp = 1.2
for k, (gid, col) in enumerate(order):
    ch = concepts.BUILD[gid](L.PLAYER[col])
    r, _ = L.place(ch, 'stand', ch['clubs']['driver' if k % 2 == 0 else 'putter'], loc=(k * sp, 0, 0), yaw=-18, name=gid)
    bpy.context.view_layer.update()
    h = L.top_height(r)
    L.label(f'{gid}  {ch["name"]}', (k * sp, 0, 2.02), 0.085, '#6A5642')
    L.label(f'{h:.2f} m', (k * sp, 0, 1.9), 0.075, '#C0612E')
L.ball(L.Vector((-0.35, -0.25, L.BALL_R)))
L.height_scale(-0.75, 3 * sp + 0.55, y=0.3)
L.camera((1.25, -14, 1.6), (1.25, 0, 0.95), ortho=5.7)
L.render(os.path.join(L.GOLFERS, 'renders', 'L1-lineup.png'), SAMPLES)
