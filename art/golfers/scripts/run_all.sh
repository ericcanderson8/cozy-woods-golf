#!/bin/sh
# Regenerate every golfer-concept render, the glbs and the lineup. SAMPLES=32 by default.
# Usage: sh run_all.sh [G1 G2 ...]
cd "$(dirname "$0")"
B=/Applications/Blender.app/Contents/MacOS/Blender
[ -f ../cache/hole1.blend ] || $B -b --python build_hole_cache.py
for g in ${@:-G1 G2 G3 G4}; do
  $B -b --python render_concept.py -- $g turn,poses,colours,glb 2>&1 | grep -E "WARN|STATS|ALPHA|RENDERED|EXPORTED|Error"
  $B -b --python render_ingame.py -- $g tee,green,follow 2>&1 | grep -E "RENDERED|Error"
done
$B -b --python render_lineup.py 2>&1 | grep -E "RENDERED|Error"
