# Builds the Cozy Woods asset kit: one .glb per asset in look-dev/kit/, plus kit/kit-sheet.png (contact sheet).
# Run: Blender -b --python build_kit.py -- <look-dev dir>
import bpy, sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C
from mathutils import Vector

ROOT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.path.dirname(__file__), '..')
KIT_DIR = os.path.join(ROOT, 'kit'); os.makedirs(KIT_DIR, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def bbox(ob):
    vs = [ob.matrix_world @ v.co for v in ob.data.vertices]
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return mn, mx

# 1) build + export each asset on its own
info = []
objs = []
for i, (stem, fn, label) in enumerate(C.KIT):
    ob = fn(); ob.name = stem
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=os.path.join(KIT_DIR, stem + '.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True)
    mn, mx = bbox(ob)
    info.append(dict(id=f'K{i + 1}', file=stem + '.glb', label=label, tris=C.tris(ob),
                     size_m=[round(mx.x - mn.x, 2), round(mx.y - mn.y, 2), round(mx.z - mn.z, 2)]))
    objs.append(ob)
    print('KIT', info[-1])
json.dump(info, open(os.path.join(KIT_DIR, 'kit.json'), 'w'), indent=1)

# 2) contact sheet: 6 x 3 grid, each asset scaled to fit its cell, ortho camera looking 22 deg down
COLS, CELL, TILT = 6, 3.0, math.radians(22)
ROW_DY = 3.45 / math.sin(TILT)
C.PAL['plinth'] = '#DCCBA6'; C.PAL['floor'] = '#EFE4CC'
for i, ob in enumerate(objs):
    c, r = i % COLS, i // COLS
    mn, mx = bbox(ob)
    ext = max(mx.x - mn.x, mx.y - mn.y, (mx.z - mn.z) * 1.05)
    s = 2.1 / ext
    stem = C.KIT[i][0]
    if stem in ('cup', 'lily_pad'): s = 2.0 / ext
    ob.scale = (s, s, s)
    ob.rotation_euler = (0, 0, math.radians(-25 if stem != 'flagstick' else 40))
    if stem == 'cup': ob.rotation_euler = (math.radians(40), 0, 0)      # tip it toward camera to see into the hole
    if stem == 'lily_pad': ob.rotation_euler = (math.radians(30), 0, math.radians(20))
    cx = (c - (COLS - 1) / 2) * CELL; cy = (2 - r) * ROW_DY
    ob.location = (cx, cy, 0.25 if stem in ('cup', 'lily_pad') else 0)
    if stem in ('cup',): ob.location.z = 0.85
    if stem == 'flagstick': ob.location.z = 0   # cup bottom origin; stands on the plinth here
    # plinth
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.25, depth=0.12, location=(cx, cy, -0.06))
    p = bpy.context.object; p.data.materials.append(C.mat('plinth'))
    # label
    d = info[i]
    bpy.ops.object.text_add(location=(cx, cy - 2.7, 0.32))
    t = bpy.context.object; t.data.body = f"{d['id']}  {d['label']}\n{d['tris']} tris · {max(d['size_m']):.2f} m"
    t.data.align_x = 'CENTER'; t.data.size = 0.2; t.rotation_euler = (math.radians(90) - TILT, 0, 0)
    t.data.materials.append(C.mat('bark_dk')); t.visible_shadow = False

bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 20, -0.12)); fl = bpy.context.object
fl.data.materials.append(C.mat('floor', rough=1.0))
sun, sd = C.add_sun(elev_deg=40, azim_deg=-140, energy=3.2)
C.setup_world(sd, strength=1.1, clouds=False)
bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 19.0
mid_y = ROW_DY * 1.0 - 0.75
cam.rotation_euler = (math.radians(90) - TILT, 0, 0)
back = Vector((0, -math.cos(TILT), math.sin(TILT))) * 60
cam.location = Vector((0, mid_y, 1.1)) + back
cam.data.clip_end = 500
C.setup_render(os.path.join(KIT_DIR, 'kit-sheet.png'), samples=32)
bpy.ops.render.render(write_still=True)
print('DONE kit sheet')
