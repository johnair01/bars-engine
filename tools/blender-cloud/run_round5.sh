#!/bin/bash
# Round 5: rebuild the six Elders' houses with their dress, run the mesh QA, then the round-5 gates. Usage: bash run_round5.sh OUTROOT
set -e; cd "$(dirname "$0")"; OUT=${1:-/tmp/round5}; mkdir -p $OUT
export LD_LIBRARY_PATH=/root/blender-here/sysroot/usr/lib/x86_64-linux-gnu; BL=/root/blender-here/blender-5.2.2-linux-x64/blender
SK=../../.claude/skills/blender-asset-qa/scripts/qa_check.py
for n in elder-shaman elder-challenger elder-regent elder-architect elder-diplomat elder-sage; do c=cards/round-4/$n.json
  $BL -b -P sect_grammar.py -- $c $OUT/$n --samples 24 --phone 2>&1 | grep "SECT_GRAMMAR\|Error\|Traceback" | sed "s/^/$n /"
  $BL -b $OUT/$n/$n.blend -P $SK -- --profile game --tol 0.05 2>&1 | grep '@@JSON@@' | sed 's/.*@@JSON@@//' > $OUT/$n/qa.json
done
python3 check_gates.py gates/round-5.json $OUT cards/round-4
