#!/bin/sh
# Renders every look-dev image into ../renders (Eevee, 1600x900, 16 samples). Run from anywhere.
cd "$(dirname "$0")/.."
B=/Applications/Blender.app/Contents/MacOS/Blender
for o in 1 4 2 3; do $B -b --python scripts/closeup.py -- $o renders/closeup-$o.png 16 100 2>&1 | grep -E "RENDERED|Error"; done
for p in "0 current" "1 1-stylized" "4 4-painterly" "2 2-semi" "3 3-realistic"; do set -- $p
  SAMPLES=16 $B -b --python scripts/course.py -- $1 renders/trees-$2.png 2>&1 | grep -E "RENDERED|CULLED|Error"; done
