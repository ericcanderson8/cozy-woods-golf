# Bakes tileable dark wood plank textures (512x256 PNG) for the v2 UI mock-ups.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python art/look-dev/ui/v2/make_wood.py
# Method: an emission-only plane seen by an ortho camera. Every texture input is periodic in U and V
# (U,V are wrapped onto two circles and fed to 4D noise/voronoi; the grain uses sin(2*pi*k*V)), so the image tiles.
import bpy, math, os

OUT = os.path.dirname(os.path.abspath(__file__))
W, H = 512, 256

WOODS = {
  # name: (ramp stops [(pos, hex)], grain bands k, distortion, knot count/scale, seed)
  'walnut':  ([(0.0, '#2a1810'), (0.35, '#3b2416'), (0.6, '#4a2e1c'), (0.85, '#5a3a24'), (1.0, '#6a4630')], 9, 2.2, 0.9, 3.0),
  # walnut-mid: about 30% lighter than walnut, between it and the A2 build's #9a6a3c planks (picked for UI v2 A2)
  'walnut-mid': ([(0.0, '#3e2516'), (0.35, '#553522'), (0.6, '#66432a'), (0.85, '#7a5234'), (1.0, '#8e6240')], 9, 2.2, 0.9, 5.0),
  'oak':     ([(0.0, '#22201c'), (0.3, '#34302a'), (0.55, '#463e33'), (0.8, '#584c3e'), (1.0, '#6b5d4c')], 13, 1.4, 0.8, 11.0),
  'charred': ([(0.0, '#120d0a'), (0.4, '#1f1611'), (0.62, '#33231a'), (0.82, '#4a3222'), (1.0, '#6a4a30')], 7, 3.0, 1.0, 27.0),
}

def hexrgb(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c] + [1.0]

def build(name, stops, k, dist, knots, seed):
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    nt = mat.node_tree; N = nt.nodes; L = nt.links; N.clear()
    def node(t, **kw):
        n = N.new(t)
        for a, v in kw.items(): setattr(n, a, v)
        return n
    def math_(op, a=None, b=None, va=None, vb=None):
        m = node('ShaderNodeMath', operation=op)
        if a is not None: L.new(a, m.inputs[0])
        elif va is not None: m.inputs[0].default_value = va
        if b is not None: L.new(b, m.inputs[1])
        elif vb is not None: m.inputs[1].default_value = vb
        return m.outputs[0]
    tc = node('ShaderNodeTexCoord'); sep = node('ShaderNodeSeparateXYZ'); L.new(tc.outputs['UV'], sep.inputs[0])
    u, v = sep.outputs[0], sep.outputs[1]
    tau = 2 * math.pi
    au = math_('MULTIPLY', u, vb=tau); av = math_('MULTIPLY', v, vb=tau)
    def torus(ru, rv, off):
        comb = node('ShaderNodeCombineXYZ')
        L.new(math_('ADD', math_('MULTIPLY', math_('COSINE', au), vb=ru), vb=off), comb.inputs[0])
        L.new(math_('MULTIPLY', math_('SINE', au), vb=ru), comb.inputs[1])
        L.new(math_('MULTIPLY', math_('COSINE', av), vb=rv), comb.inputs[2])
        w = math_('ADD', math_('MULTIPLY', math_('SINE', av), vb=rv), vb=off)
        return comb.outputs[0], w
    # long streaky noise: stretched along U (small radius in V means slow variation across, so we flip: grain runs along U)
    vec, w = torus(0.6, 2.2, seed)
    nz = node('ShaderNodeTexNoise', noise_dimensions='4D'); nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 6
    L.new(vec, nz.inputs['Vector']); L.new(w, nz.inputs['W'])
    # knots: 4D voronoi; distance to nearest feature makes rings that the grain bends around
    vec2, w2 = torus(1.0, 1.0, seed * 1.7)
    vo = node('ShaderNodeTexVoronoi', voronoi_dimensions='4D'); vo.inputs['Scale'].default_value = knots
    L.new(vec2, vo.inputs['Vector']); L.new(w2, vo.inputs['W'])
    d = vo.outputs['Distance']
    knot = math_('POWER', math_('MAXIMUM', math_('SUBTRACT', va=1.0, b=math_('MULTIPLY', d, vb=2.6)), vb=0.0), vb=2.0)  # 1 at knot centre -> 0 at r~.38
    sepc = node('ShaderNodeSeparateColor'); L.new(vo.outputs['Color'], sepc.inputs[0])
    knot = math_('MULTIPLY', knot, math_('GREATER_THAN', sepc.outputs[0], vb=0.55))  # only some cells grow a knot
    core = math_('POWER', knot, vb=6.0)
    # phase = 2*pi*k*v + dist*noise + 18*knot  -> grain lines; tileable because k is an integer
    ph = math_('ADD', math_('MULTIPLY', v, vb=tau * k), math_('MULTIPLY', nz.outputs['Fac'], vb=dist * 6))
    ph = math_('ADD', ph, math_('MULTIPLY', knot, vb=22.0))
    grain = math_('MULTIPLY', math_('ADD', math_('SINE', ph), vb=1.0), vb=0.5)
    grain = math_('POWER', grain, vb=1.6)
    # fine pores: high-frequency 4D noise
    vec3, w3 = torus(0.25, 6.0, seed * 0.3)
    fine = node('ShaderNodeTexNoise', noise_dimensions='4D'); fine.inputs['Scale'].default_value = 6.0; fine.inputs['Detail'].default_value = 8
    L.new(vec3, fine.inputs['Vector']); L.new(w3, fine.inputs['W'])
    val = math_('ADD', math_('MULTIPLY', grain, vb=0.55), math_('MULTIPLY', fine.outputs['Fac'], vb=0.45))
    val = math_('SUBTRACT', val, math_('MULTIPLY', core, vb=1.2))  # dark knot hearts
    val = math_('ADD', val, math_('MULTIPLY', math_('SUBTRACT', nz.outputs['Fac'], vb=0.5), vb=0.5))  # broad tone drift
    ramp = node('ShaderNodeValToRGB'); L.new(val, ramp.inputs[0])
    els = ramp.color_ramp.elements
    while len(els) > 1: els.remove(els[-1])
    els[0].position, els[0].color = stops[0][0], hexrgb(stops[0][1])
    for p, c in stops[1:]:
        e = els.new(p); e.color = hexrgb(c)
    em = node('ShaderNodeEmission'); L.new(ramp.outputs[0], em.inputs[0])
    out = node('ShaderNodeOutputMaterial'); L.new(em.outputs[0], out.inputs[0])
    return mat

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.device = 'CPU'
sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.resolution_percentage = 100
sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'
sc.render.filter_size = 0.01  # no pixel filter blur across the tile seam
bpy.ops.mesh.primitive_plane_add(size=1); pl = bpy.context.object; pl.scale = (2, 1, 1)
bpy.ops.object.camera_add(location=(0, 0, 5)); cam = bpy.context.object
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0; sc.camera = cam
for name, (stops, k, dist, knots, seed) in WOODS.items():
    pl.data.materials.clear(); pl.data.materials.append(build(name, stops, k, dist, knots, seed))
    sc.render.filepath = os.path.join(OUT, f'wood-{name}.png')
    bpy.ops.render.render(write_still=True)
    print('wrote', sc.render.filepath)
