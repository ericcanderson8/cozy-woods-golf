# Style exploration 2: a real (exaggerated) golf hole on terrain, greybox vs Cozy Woods.
# Same heightfield and surface map in both; only materials, lighting and scenery change.
# Run: Blender -b --python build_course.py -- <grey|woods> <out.png>
import bpy, sys, math, random
from mathutils import Vector

style = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'woods'
out = sys.argv[sys.argv.index('--') + 2] if '--' in sys.argv else '/tmp/course.png'
WOODS = style == 'woods'
rng = random.Random(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ───────── The hole: a 170 m par 4 running along +Y ─────────
# tee on a hill (y≈0) → fairway valley → chasm at y≈105–115 → raised green on a plateau (y≈135–150)
def fairway_x(y):            # the fairway bends gently to the left
    return -12 * math.sin(y / 60)

def height(x, y):
    h = 6 * math.sin(x / 23) * math.cos(y / 31) + 3 * math.sin((x + y) / 13)   # rolling ground
    h += max(0, 10 - y * 0.35)                                                  # tee hill
    dx = x - fairway_x(y)
    h -= 7 * math.exp(-(dx / 22) ** 2) * (0.4 + 0.6 * min(1, y / 40))         # fairway valley
    h += 2.5 * (abs(dx) / 40) ** 2                                              # sides rise to banks
    if 135 <= y <= 155: h = max(h, 7 + 0.3 * math.cos(x / 5))                   # raised green plateau
    if 104 <= y <= 116 and abs(dx) < 45: h -= 22                                # the chasm
    r = (x - 18) ** 2 / 90 + (y - 62) ** 2 / 160
    if r < 2.2: h = min(h, -1.6 - 3.5 * max(0, 1 - r) + 2.0 * max(0, r - 1))   # smooth pond basin
    return h

def surface(x, y):
    dx = x - fairway_x(y)
    if 104 <= y <= 116 and abs(dx) < 45: return 'chasm'
    if (x - 18) ** 2 / 90 + (y - 62) ** 2 / 160 < 1: return 'water'
    if (x - fairway_x(145)) ** 2 + ((y - 145) * 1.3) ** 2 < 9 ** 2: return 'green'
    if (x - 6) ** 2 + (y - 130) ** 2 < 4.5 ** 2 or (x - fairway_x(85) + 5) ** 2 + (y - 85) ** 2 < 3.5 ** 2: return 'sand'
    if (x - fairway_x(147) - 12) ** 2 + (y - 147) ** 2 < 4 ** 2: return 'sand'
    if y < 8 and abs(x) < 4: return 'tee'
    if abs(dx) < 11 and y < 104: return 'fairway'
    if 116 < y < 160 and abs(dx) < 14: return 'fairway'
    return 'rough'

COL = {
  'grey':  dict(green=(0.55,0.85,0.5), fairway=(0.35,0.62,0.32), rough=(0.18,0.34,0.17), sand=(0.82,0.72,0.5), water=(0.2,0.35,0.85), chasm=(0.05,0.02,0.02), tee=(0.95,0.95,0.95), cliff=(0.45,0.45,0.45)),
  'woods': dict(green=(0.35,0.72,0.22), fairway=(0.24,0.55,0.13), rough=(0.12,0.3,0.07), sand=(0.88,0.74,0.48), water=(0.1,0.32,0.42), chasm=(0.22,0.17,0.14), tee=(0.3,0.6,0.16), cliff=(0.42,0.36,0.3)),
}[style]

def mat(name, color, rough=0.9, emit=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    return m
SURF = ['green', 'fairway', 'rough', 'sand', 'water', 'chasm', 'tee', 'cliff']
MATS = {k: mat(k, COL[k], rough=0.1 if k == 'water' else 0.9) for k in SURF}

# ───────── Terrain mesh (heightfield) ─────────
W, L, STEP = 130, 190, 1.25
bpy.ops.mesh.primitive_grid_add(x_subdivisions=int(W / STEP), y_subdivisions=int(L / STEP), size=1)
terr = bpy.context.object; terr.name = 'terrain'
terr.scale = (W, L, 1); bpy.ops.object.transform_apply(scale=True)
terr.location = (0, L / 2 - 20, 0); bpy.ops.object.transform_apply(location=True)
me = terr.data
for v in me.vertices:
    v.co.z = height(v.co.x, v.co.y)
for k in SURF: me.materials.append(MATS[k])
for poly in me.polygons:
    c = poly.center
    s = surface(c.x, c.y)
    if s == 'chasm' or (poly.normal.z < 0.55 and s not in ('water',)): s = 'cliff' if s != 'chasm' else 'chasm'
    poly.material_index = SURF.index(s)
if not WOODS:
    pass
else:
    bpy.ops.object.shade_flat()

# Water surface
bpy.ops.mesh.primitive_circle_add(vertices=48, radius=1, fill_type='NGON', location=(18, 62, -1.75))
w = bpy.context.object; w.scale = (math.sqrt(90) * 1.25, math.sqrt(160) * 1.25, 1); w.data.materials.append(MATS['water'])

# Cup and flag on the green
gx, gy = fairway_x(145) + 2, 146
gz = height(gx, gy)
bpy.ops.mesh.primitive_cylinder_add(radius=0.06, depth=4, location=(gx, gy, gz + 2))
bpy.context.object.data.materials.append(mat('pole', (0.95, 0.95, 0.9)))
bpy.ops.mesh.primitive_cube_add(size=1, location=(gx, gy + 0.9, gz + 3.6)); f = bpy.context.object
f.scale = (0.05, 1.8, 1.1); f.data.materials.append(mat('flag', (0.92, 0.3, 0.12) if WOODS else (1, 1, 1)))
# Ball on the tee (oversized marker so it reads from far away)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.35, location=(0, 3, height(0, 3) + 0.35))
bpy.context.object.data.materials.append(mat('ball', (1, 1, 1), rough=0.3))

# ───────── Scenery (Cozy Woods only) ─────────
def tree(x, y, s):
    z = height(x, y)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.35 * s, depth=3 * s, vertices=7, location=(x, y, z + 1.5 * s))
    bpy.context.object.data.materials.append(LEAVES['bark'])
    for r, hz in [(2.4, 3.6), (1.9, 5.0), (1.2, 6.1)]:
        bpy.ops.mesh.primitive_ico_sphere_add(radius=r * s, subdivisions=1, location=(x + rng.uniform(-.4, .4), y + rng.uniform(-.4, .4), z + hz * s))
        bpy.context.object.data.materials.append(rng.choice(LEAVES['leaf']))
if WOODS:
    LEAVES = {'bark': mat('bark', (0.3, 0.18, 0.1)), 'leaf': [mat('l1', (0.15, 0.4, 0.1)), mat('l2', (0.24, 0.48, 0.12)), mat('l3', (0.5, 0.56, 0.14)), mat('l4', (0.62, 0.48, 0.12))]}
    placed = 0
    for i in range(1400):
        x, y = rng.uniform(-62, 62), rng.uniform(-15, 168)
        s = surface(x, y)
        if s != 'rough' or abs(x - fairway_x(y)) < 17 or height(x, y) < -3: continue
        tree(x, y, rng.uniform(0.8, 1.4)); placed += 1
        if placed > 170: break
    for i in range(60):  # mossy rocks along the chasm rim and pond
        x = rng.uniform(-40, 40); y = rng.choice([rng.uniform(100, 104), rng.uniform(116, 120)])
        bpy.ops.mesh.primitive_ico_sphere_add(radius=rng.uniform(0.6, 1.6), subdivisions=1, location=(x, y, height(x, y)))
        bpy.context.object.data.materials.append(mat('rock', rng.choice([(0.42, 0.4, 0.36), (0.32, 0.38, 0.2)])))
    for i in range(10):
        bpy.ops.mesh.primitive_cylinder_add(radius=rng.uniform(0.5, 0.9), depth=0.05, vertices=10, location=(18 + rng.uniform(-6, 6), 62 + rng.uniform(-9, 9), -1.7))
        bpy.context.object.data.materials.append(mat('lily', (0.25, 0.55, 0.2)))
    # a wooden footbridge prop beside the line of play (visual only)
    bx = fairway_x(110) - 30
    bpy.ops.mesh.primitive_cube_add(size=1, location=(bx, 110, height(bx, 101) + 0.3)); b = bpy.context.object
    b.scale = (2.2, 16, 0.3); b.data.materials.append(mat('wood', (0.48, 0.28, 0.12)))

# ───────── Light, sky, camera ─────────
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']
if WOODS:  # physical sunset sky
    sky = world.node_tree.nodes.new('ShaderNodeTexSky'); sky.sky_type = 'NISHITA'
    sky.sun_elevation = math.radians(9); sky.sun_rotation = math.radians(200); sky.air_density = 1.6; sky.dust_density = 2.5
    world.node_tree.links.new(sky.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.35
    # what the camera sees as sky: a warm sunset gradient (lighting still comes from the physical sky)
    nt = world.node_tree; lp = nt.nodes.new('ShaderNodeLightPath'); mix = nt.nodes.new('ShaderNodeMixShader')
    sb = nt.nodes.new('ShaderNodeBackground'); tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[0].color = (1.0, 0.62, 0.38, 1)
    ramp.color_ramp.elements[1].position = 0.45; ramp.color_ramp.elements[1].color = (0.45, 0.62, 0.95, 1)
    nt.links.new(tc.outputs['Generated'], sep.inputs['Vector']); nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], sb.inputs['Color']); sb.inputs['Strength'].default_value = 1.0
    out_node = nt.nodes['World Output']
    nt.links.new(bg.outputs['Background'], mix.inputs[1]); nt.links.new(sb.outputs['Background'], mix.inputs[2])
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac']); nt.links.new(mix.outputs['Shader'], out_node.inputs['Surface'])
else:
    bg.inputs['Color'].default_value = (0.78, 0.78, 0.8, 1); bg.inputs['Strength'].default_value = 0.7
bpy.ops.object.light_add(type='SUN'); sun = bpy.context.object
sun.data.energy = 5 if WOODS else 3.2; sun.data.color = (1.0, 0.78, 0.55) if WOODS else (1, 1, 1)
sun.rotation_euler = (math.radians(62), 0, math.radians(-40))
bpy.ops.object.camera_add(location=(28, -22, 42)); cam = bpy.context.object; scene.camera = cam
cam.data.lens = 24; cam.data.clip_end = 1000
cam.rotation_euler = (Vector((-6, 100, -8)) - cam.location).to_track_quat('-Z', 'Y').to_euler()

for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try: scene.render.engine = eng; break
    except Exception: pass
scene.render.resolution_x, scene.render.resolution_y = 1600, 900
if WOODS:
    try: scene.view_settings.look = 'AgX - Punchy'
    except Exception: pass
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print('RENDERED', style, out)
