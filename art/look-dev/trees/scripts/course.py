# Course view: hole 1 from the tee (the scene, camera, light and tree placement of ../../scripts/build_hole.py),
# with the kit trees swapped for one option's trees. build_hole.py is run unchanged except for three text patches:
# the output path, the tree builders (monkey-patched in common), and trees far outside the tee view are dropped
# before rendering (same rule for every option, including the current kit) to keep memory and time down.
# Run: Blender -b --python course.py -- <option 0|1|2|3> <out.png>     (0 = the current kit trees)
import bpy, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
argv = sys.argv[sys.argv.index('--') + 1:]
OPT = int(argv[0]); OUT = os.path.abspath(argv[1])
LOOKDEV = os.path.normpath(os.path.join(HERE, '..', '..'))
import trees as TR
C = TR.C
if OPT:
    seeds = {'round': 4, 'autumn': 7, 'pine': 11}
    def maker(kind):
        def f(*a, **k): return TR.build(OPT, kind, seeds[kind], name=f'tree{OPT}_{kind}')
        return f
    C.tree_round, C.tree_autumn, C.tree_pine = maker('round'), maker('autumn'), maker('pine')
src = open(os.path.join(LOOKDEV, 'scripts', 'build_hole.py')).read()
a = "out = os.path.join(OUT_DIR, f'hole1-{vname}.png')"
assert a in src; src = src.replace(a, "out = __OUT__")
a = "for vname in VIEWS:\n"
CULL = '''import math as _m
_vd = VIEWDEF['tee']; _fw = (_vd['at'] - _vd['loc']); _fw.z = 0; _fw.normalize()
_names = [p.name for p in proto.values()]
_gone = 0
for _o in list(scene.objects):
    if _o.type != 'MESH' or _o.name.split('.')[0] not in _names or _o.location.z < -100: continue
    _r = _o.location - _vd['loc']; _r.z = 0
    if _r.length < 25: continue
    if _r.normalized().dot(_fw) < _m.cos(_m.radians(58)) or _r.length > 260:
        bpy.data.objects.remove(_o, do_unlink=True); _gone += 1
print('CULLED', _gone)
'''
assert a in src; src = src.replace(a, CULL + a, 1)
sys.argv = [sys.argv[0], '--', LOOKDEV, 'base', 'tee']
g = {'__name__': '__main__', '__file__': os.path.join(LOOKDEV, 'scripts', 'build_hole.py'), '__OUT__': OUT}
exec(compile(src, g['__file__'], 'exec'), g)
