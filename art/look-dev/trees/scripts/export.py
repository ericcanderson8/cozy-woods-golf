# Builds all twelve trees, writes stats.json (tris, draw materials, alpha), and exports the broadleaf of each (options 1-4)
# option as exports/tree-<n>.glb (+Y up, textures embedded). Run: Blender -b --python export.py
import bpy, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import trees as TR
C = TR.C
OUTD = os.path.normpath(os.path.join(TR.HERE, '..', 'exports')); os.makedirs(OUTD, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
TR.ensure_sapling()
seeds = {'round': 4, 'autumn': 7, 'pine': 11}
stats = {'0': {}}
for kind, fn in (('round', C.tree_round), ('autumn', C.tree_autumn), ('pine', C.tree_pine)):
    ob = fn(); stats['0'][kind] = dict(tris=C.tris(ob), materials=len(ob.data.materials), alpha=False)
    bpy.data.objects.remove(ob, do_unlink=True)
for opt in (1, 2, 3, 4):
    stats[str(opt)] = {}
    for kind in TR.KINDS:
        ob = TR.build(opt, kind, seeds[kind])
        stats[str(opt)][kind] = TR.stats(ob)
        if kind == 'round':
            bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
            p = os.path.join(OUTD, f'tree-{opt}.glb')
            bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
            stats[str(opt)][kind]['glb'] = os.path.basename(p); stats[str(opt)][kind]['glb_kb'] = round(os.path.getsize(p) / 1024)
        bpy.data.objects.remove(ob, do_unlink=True)
json.dump(stats, open(os.path.join(TR.HERE, '..', 'stats.json'), 'w'), indent=1)
print('STATS', json.dumps(stats))
