# Close-up: one tree of each kind for an option, the Rambler golfer (G1.glb) for scale, on a grass ground.
# Run: Blender -b --python closeup.py -- <option 1|2|3> <out.png> [samples] [scale%]
import bpy, sys, os, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import trees as TR
C = TR.C
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OPT = int(argv[0]); OUT = os.path.abspath(argv[1])
SAMPLES = int(argv[2]) if len(argv) > 2 else 24
PCT = int(argv[3]) if len(argv) > 3 else 100
GAME = os.path.normpath(os.path.join(TR.HERE, '..', '..', '..', '..'))
G1 = os.path.join(GAME, 'core', 'art', 'assets', 'golfers', 'G1.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
TR.ensure_sapling()

layout = [('round', (-5.2, 1.0), 4), ('autumn', (0.4, 3.2), 7), ('pine', (5.6, 1.2), 11)]
info = {}
for kind, (x, y), seed in layout:
    if OPT == 0:   # the current kit trees, for reference
        ob = {'round': C.tree_round, 'autumn': C.tree_autumn, 'pine': C.tree_pine}[kind]()
    else:
        ob = TR.build(OPT, kind, seed)
    ob.location = (x, y, 0); ob.rotation_euler = (0, 0, {'round': 0.4, 'autumn': 2.0, 'pine': 0.9}[kind])
    info[kind] = TR.stats(ob) if OPT else dict(tris=C.tris(ob))
print('STATS', json.dumps(info))

# golfer, standing in front between the broadleaf and the birch, facing the camera a little
bpy.ops.import_scene.gltf(filepath=G1)
root = next(o for o in bpy.context.selected_objects if o.parent is None)
for o in bpy.data.objects:
    if o.name in ('club_chipper', 'club_putter'): o.hide_render = True
# G1 ships with the magenta "player colour" sentinel (#FF00FE and its darker shading steps); tint it to a normal
# player blue (#3C78D8) for these renders, keeping each step's brightness
for m in bpy.data.materials:
    bn = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
    if not bn: continue
    c = bn.inputs['Base Color'].default_value
    if c[1] < 0.01 and c[0] > 0.3 and abs(c[0] - c[2]) < 0.05:
        k = C.lin_to_srgb(c[0]) if hasattr(C, 'lin_to_srgb') else (c[0] ** (1 / 2.2))
        bn.inputs['Base Color'].default_value = (*C.lin('#%02X%02X%02X' % tuple(int(round(v * 255 * k)) for v in C.srgb('#3C78D8'))), 1)
root.location = (-2.2, -2.6, 0); root.rotation_euler = (0, 0, math.radians(200))

# grass ground: rough colour with soft patches (big plane) + a lighter mown strip in front
bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0)); g = bpy.context.object
m = bpy.data.materials.new('ground'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.08; nz.inputs['Detail'].default_value = 2
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (*C.lin(C.PAL['rough_dk']), 1); ramp.color_ramp.elements[1].color = (*C.lin(C.PAL['rough_lt']), 1)
ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[1].position = 0.65
nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
b.inputs['Roughness'].default_value = 1.0
g.data.materials.append(m)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -6, 0.005)); s = bpy.context.object; s.scale = (60, 6, 1)
s.data.materials.append(C.mat('fairway', rough=1.0))

# grass tufts scattered on the rough (the kit tufts, linked duplicates) so the ground reads like the course
rng = random.Random(3)
tufts = [C.tuft_short(), C.tuft_tall()]
for t in tufts: t.location = (0, 0, -100)
for i in range(1400):
    x = rng.uniform(-14, 14); y = rng.uniform(-3.2, 14)
    if y < -2.9: continue
    o = rng.choice(tufts).copy(); scene.collection.objects.link(o)
    o.location = (x, y, 0); o.rotation_euler = (0, 0, rng.uniform(0, 6.28)); s_ = rng.uniform(0.8, 1.4); o.scale = (s_, s_, s_)

sun, sd = C.add_sun(elev_deg=27, azim_deg=-40, energy=4.6)
C.setup_world(sd, strength=0.9)

bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam
cam.location = (0.0, -14.0, 1.9); C.look_at(cam, (0.0, 2.0, 2.9)); cam.data.lens = 30; cam.data.clip_end = 600
C.setup_render(OUT, samples=SAMPLES)
scene.render.resolution_percentage = PCT
try: scene.eevee.use_shadows = True; scene.eevee.shadow_ray_count = 1; scene.eevee.shadow_step_count = 4
except Exception: pass
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
