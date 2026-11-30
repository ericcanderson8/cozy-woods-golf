# Builds the dressed Cozy Woods hole 1 (look-dev/scripts/build_hole.py, everything up to its camera/render section)
# and saves it as golfers/cache/hole1.blend, so the in-game golfer shots can reuse it without rebuilding.
# Run: Blender -b --python build_hole_cache.py
import bpy, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
GOLFERS = os.path.normpath(os.path.join(HERE, '..'))
LOOKDEV = os.path.normpath(os.path.join(GOLFERS, '..', 'look-dev'))
src_path = os.path.join(LOOKDEV, 'scripts', 'build_hole.py')
src = open(src_path).read()
cut = src.index('# ───────── cameras')
sys.argv = [sys.argv[0], '--', LOOKDEV, 'base', 'tee']
sys.path.insert(0, os.path.dirname(src_path))
g = {'__file__': src_path, '__name__': '__hole__'}
exec(compile(src[:cut], src_path, 'exec'), g)
# pack the generated colour-map images so the .blend is self-contained
for im in bpy.data.images:
    try: im.pack()
    except Exception as e: print('pack fail', im.name, e)
os.makedirs(os.path.join(GOLFERS, 'cache'), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(GOLFERS, 'cache', 'hole1.blend'), compress=True)
print('SAVED hole1.blend')
