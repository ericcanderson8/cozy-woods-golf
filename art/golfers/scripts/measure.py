# Prints the deepest arm/hand/club penetration into the body for every concept and pose.
# Run: Blender -b --python measure.py
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glib as L, concepts
for gid in ('G1', 'G2', 'G3', 'G4'):
    ch = concepts.BUILD[gid](L.PLAYER['blue'])
    for club in ('driver', 'putter'):
        for pose in L.POSES:
            if club == 'putter' and pose in ('top', 'impact'): continue
            mats, info = L.solve_clear(ch, pose, ch['clubs'][club])
            d, w = L.penetration(ch, mats, ch['clubs'][club], detail=True)
            print(f'PEN {gid} {club:6s} {pose:8s} before {info["pen_before"]*100:5.1f} cm  after {d*100:5.1f} cm  {w:22s} adj={info["adj"]}')
