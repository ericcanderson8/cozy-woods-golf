# Style exploration: one sample mini-golf hole, rendered in several looks.
# The layout is identical in every style; only materials, lighting and scenery change.
# Run: Blender -b --python build_hole.py -- <style> <out.png>
#   styles: grey, toy, woods, neon
import bpy, sys, math, random
from mathutils import Vector

style = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'grey'
out = sys.argv[sys.argv.index('--') + 2] if '--' in sys.argv else '/tmp/hole.png'
rng = random.Random(7)  # same scenery placement in every style

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ───────── Palettes per style ─────────
P = {
  'grey':  dict(green=(0.45,0.62,0.45), wall=(0.55,0.55,0.55), ground=(0.35,0.35,0.35), ramp=(0.6,0.6,0.6), water=(0.2,0.35,0.8), hazard=(0.8,0.2,0.2), interact=(0.9,0.8,0.1), cup=(1,1,1), flag=(1,1,1), tee=(1,1,1), sky=(0.75,0.75,0.75), rough=0.8),
  'toy':   dict(green=(0.18,0.85,0.35), wall=(1.0,0.35,0.45), ground=(0.98,0.85,0.55), ramp=(0.35,0.55,1.0), water=(0.15,0.75,1.0), hazard=(1.0,0.5,0.1), interact=(1.0,0.85,0.1), cup=(1,1,1), flag=(1.0,0.2,0.6), tee=(0.6,0.3,1.0), sky=(0.55,0.8,1.0), rough=0.25),
  'woods': dict(green=(0.2,0.6,0.12), wall=(0.5,0.28,0.12), ground=(0.12,0.36,0.08), ramp=(0.5,0.47,0.42), water=(0.12,0.3,0.42), hazard=(0.55,0.2,0.1), interact=(0.95,0.7,0.25), cup=(0.95,0.93,0.85), flag=(0.9,0.35,0.15), tee=(0.75,0.6,0.4), sky=(1.0,0.62,0.38), rough=0.9),
  'neon':  dict(green=(0.03,0.05,0.12), wall=(0.0,0.9,1.0), ground=(0.01,0.01,0.03), ramp=(1.0,0.1,0.8), water=(0.2,0.1,0.9), hazard=(1.0,0.2,0.3), interact=(1.0,0.9,0.1), cup=(0.2,1.0,0.4), flag=(0.2,1.0,0.4), tee=(1.0,0.4,0.1), sky=(0.01,0.0,0.04), rough=0.3),
}[style]

def mat(name, color, rough=None, emit=0.0, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = P['rough'] if rough is None else rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1)
        b.inputs['Emission Strength'].default_value = emit
    return m

NEON = style == 'neon'
M = {k: mat(k, P[k]) for k in ['green','wall','ground','ramp','water','hazard','interact','cup','flag','tee']}
if NEON:
    for k, e in [('wall',6),('ramp',5),('cup',8),('flag',6),('tee',5),('interact',6),('water',2)]:
        M[k] = mat(k+'_glow', P[k], emit=e)
if style == 'toy':
    for k in ['wall','ramp','interact','flag','tee']: M[k] = mat(k+'_plastic', P[k], rough=0.15)
if style == 'woods':
    M['water'] = mat('water_w', P['water'], rough=0.05)

def box(name, size, loc, m, bevel=0.0, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel and style in ('toy','woods'):
        mod = o.modifiers.new('bevel', 'BEVEL'); mod.width = bevel; mod.segments = 4 if style == 'toy' else 2
    o.data.materials.append(m)
    if style != 'grey': bpy.ops.object.shade_smooth() if style == 'toy' else None
    return o

def cyl(name, r, h, loc, m, verts=24, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=loc, vertices=verts, rotation=rot)
    o = bpy.context.object; o.name = name; o.data.materials.append(m); return o

# ───────── The playable layout (identical in every style) ─────────
# Fairway runs along +Y. Ball scale: 0.1 m. Cup: 0.25 m.
box('ground', (120, 120, 0.2), (0, 6, -0.1), M['ground'])
box('fairway', (3, 11, 0.1), (0, 5.5, 0.05), M['green'])
for side in (-1, 1):  # side walls
    box(f'wall_{side}', (0.2, 11, 0.3), (side * 1.6, 5.5, 0.15), M['wall'], bevel=0.06)
box('wall_back', (3.4, 0.2, 0.3), (0, 11.1, 0.15), M['wall'], bevel=0.06)
box('wall_front', (3.4, 0.2, 0.3), (0, -0.1, 0.15), M['wall'], bevel=0.06)
box('tee', (0.6, 0.6, 0.03), (0, 0.8, 0.115), M['tee'])
box('ramp', (1.4, 1.6, 0.1), (0, 4.0, 0.25), M['ramp'], bevel=0.03, rot=(math.radians(14), 0, 0))
box('green_raised', (3, 3.4, 0.4), (0, 9.3, 0.2), M['green'], bevel=0.04)
cyl('cup', 0.125, 0.02, (0.5, 9.6, 0.405), M['cup'], verts=32)
cyl('flagpole', 0.015, 1.2, (0.5, 9.6, 1.0), M['cup'], verts=8)
box('flag', (0.02, 0.35, 0.22), (0.5, 9.78, 1.48), M['flag'])
# A spinning-blade obstacle (yellow = interactive) in the middle of the run
cyl('blade_hub', 0.12, 0.5, (0, 6.4, 0.35), M['interact'], verts=16)
box('blade', (2.2, 0.1, 0.08), (0, 6.4, 0.45), M['interact'], bevel=0.02, rot=(0, 0, math.radians(25)))
box('bumper_l', (0.5, 0.5, 0.25), (-0.9, 2.3, 0.22), M['hazard'], bevel=0.1)
box('bumper_r', (0.5, 0.5, 0.25), (0.9, 7.6, 0.22), M['hazard'], bevel=0.1)
# Pond beside the fairway
bpy.ops.mesh.primitive_circle_add(vertices=40, radius=2.2, fill_type='NGON', location=(4.2, 5.0, 0.01))
pond = bpy.context.object; pond.scale = (1, 1.5, 1); pond.data.materials.append(M['water'])
# Ball on the tee
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, location=(0, 0.8, 0.18), segments=24, ring_count=12)
ball = bpy.context.object; ball.data.materials.append(mat('ball', (1, 1, 1), rough=0.3, emit=3 if NEON else 0))

# ───────── Scenery (only in dressed styles) ─────────
def tree(x, y, s):
    if style == 'toy':
        cyl('trunk', 0.12*s, 0.8*s, (x, y, 0.4*s), mat('trunk', (0.85,0.55,0.25), rough=0.3), verts=12)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.6*s, location=(x, y, 1.2*s), segments=16, ring_count=10)
        o = bpy.context.object; bpy.ops.object.shade_smooth()
        o.data.materials.append(mat('leaf', rng.choice([(0.3,0.9,0.4),(1.0,0.55,0.7),(0.55,0.85,1.0)]), rough=0.2))
    elif style == 'woods':
        cyl('trunk', 0.14*s, 1.2*s, (x, y, 0.6*s), mat('bark', (0.3,0.18,0.1)), verts=8)
        for i, (r, z) in enumerate([(0.9, 1.4), (0.7, 1.9), (0.45, 2.3)]):
            bpy.ops.mesh.primitive_ico_sphere_add(radius=r*s, subdivisions=1, location=(x+rng.uniform(-.1,.1), y+rng.uniform(-.1,.1), z*s))
            o = bpy.context.object
            o.data.materials.append(mat('leaf', rng.choice([(0.15,0.38,0.1),(0.22,0.45,0.12),(0.45,0.55,0.15)])))
    elif style == 'neon':
        bpy.ops.mesh.primitive_cone_add(radius1=0.5*s, depth=1.8*s, vertices=6, location=(x, y, 0.9*s))
        o = bpy.context.object
        w = o.modifiers.new('wire', 'WIREFRAME'); w.thickness = 0.03
        o.data.materials.append(mat('neontree', rng.choice([(0,0.9,1),(1,0.1,0.8),(0.5,0.2,1)]), emit=5))

if style != 'grey':
    spots = [(-4,2,1.2),(-3.5,8,1.5),(-5,12,1.1),(3.5,12.5,1.4),(6.5,9,1.0),(-6,5,1.3),(2.5,-2,0.9),(7,2,1.2),(-2.5,14,1.3),(5,15,1.5)]
    for x, y, s in spots: tree(x, y, s)
if style == 'woods':
    for i in range(14):  # mossy rocks and lily pads, flowers
        a = rng.uniform(0, 2*math.pi)
        bpy.ops.mesh.primitive_ico_sphere_add(radius=rng.uniform(0.15,0.35), subdivisions=1, location=(4.2+2.3*math.cos(a), 5+3.3*math.sin(a), 0.05))
        bpy.context.object.data.materials.append(mat('rock', rng.choice([(0.4,0.42,0.38),(0.3,0.4,0.2)])))
    for i in range(6):
        cyl('lily', rng.uniform(0.15,0.3), 0.01, (4.2+rng.uniform(-1.2,1.2), 5+rng.uniform(-2,2), 0.03), mat('lily', (0.25,0.55,0.2)), verts=10)
    for i in range(40):
        x, y = rng.uniform(-7,8), rng.uniform(-3,16)
        if abs(x) < 2.0 and -0.5 < y < 11.5: continue
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.06, location=(x, y, 0.06), segments=6, ring_count=4)
        bpy.context.object.data.materials.append(mat('flower', rng.choice([(0.95,0.85,0.2),(0.9,0.4,0.6),(0.4,0.6,1.0),(1,1,1)])))
if style == 'toy':
    for i in range(10):  # candy-coloured balloons/puffs around the course
        bpy.ops.mesh.primitive_uv_sphere_add(radius=rng.uniform(0.2,0.4), location=(rng.choice([-1,1])*rng.uniform(2.5,7), rng.uniform(-2,15), rng.uniform(0.2,0.4)), segments=16, ring_count=8)
        o = bpy.context.object; bpy.ops.object.shade_smooth()
        o.data.materials.append(mat('puff', rng.choice([(1,0.6,0.8),(0.6,0.9,1),(1,0.9,0.4),(0.7,1,0.6)]), rough=0.2))
if NEON:
    for i in range(12):  # glowing lane markers along the fairway edges
        for side in (-1, 1):
            cyl('marker', 0.04, 0.05, (side*1.85, i*0.9+0.3, 0.32), mat('mk', (1,0.1,0.8) if side < 0 else (0,0.9,1), emit=8), verts=8)

# ───────── Lighting and camera ─────────
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (*P['sky'], 1)
bg.inputs['Strength'].default_value = {'grey': 0.8, 'toy': 1.0, 'woods': 0.6, 'neon': 0.15}[style]
bpy.ops.object.light_add(type='SUN', location=(5, -5, 10))
sun = bpy.context.object
sun.data.energy = {'grey': 3, 'toy': 3.5, 'woods': 5, 'neon': 0.3}[style]
sun.data.color = {'grey': (1,1,1), 'toy': (1,0.97,0.9), 'woods': (1.0,0.75,0.5), 'neon': (0.5,0.4,1)}[style]
sun.rotation_euler = (math.radians(50 if style != 'woods' else 70), 0, math.radians(35 if style != 'woods' else -60))

bpy.ops.object.camera_add(location=(5.5, -4.5, 5.0))
cam = bpy.context.object; scene.camera = cam; cam.data.lens = 30
cam.rotation_euler = (Vector((0, 6, 0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()

# ───────── Render ─────────
for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try: scene.render.engine = eng; break
    except Exception: pass
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.view_settings.view_transform = 'AgX' if 'AgX' in [v.identifier for v in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
# Colour handling: Standard keeps candy/neon colours saturated; AgX Punchy gives the woods depth.
if style in ('toy', 'neon'): scene.view_settings.view_transform = 'Standard'
elif style == 'woods':
    try: scene.view_settings.look = 'AgX - Punchy'
    except Exception: pass
if NEON:  # glow via the compositor (Eevee in Blender 4.2+ has no bloom switch)
    scene.use_nodes = True
    nt = scene.node_tree; rl = nt.nodes.new('CompositorNodeRLayers'); comp = nt.nodes.new('CompositorNodeComposite')
    g = nt.nodes.new('CompositorNodeGlare'); g.glare_type = 'FOG_GLOW'; g.quality = 'HIGH'; g.threshold = 0.6; g.size = 8
    nt.links.new(rl.outputs['Image'], g.inputs['Image']); nt.links.new(g.outputs['Image'], comp.inputs['Image'])
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print('RENDERED', style, out)
