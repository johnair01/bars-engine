#!/bin/bash
# Build every round-4 card, run the mesh QA on each, then the gates. Usage: bash run_round4.sh OUTROOT
set -e; cd "$(dirname "$0")"; OUT=${1:-/tmp/round4}; mkdir -p $OUT
export LD_LIBRARY_PATH=/root/blender-here/sysroot/usr/lib/x86_64-linux-gnu; BL=/root/blender-here/blender-5.2.2-linux-x64/blender
SK=../../.claude/skills/blender-asset-qa/scripts/qa_check.py
for c in cards/round-4/*.json; do n=$(basename $c .json)
  $BL -b -P sect_grammar.py -- $c $OUT/$n --samples 24 --phone 2>&1 | grep SECT_GRAMMAR | sed "s/^/$n /"
  $BL -b $OUT/$n/$n.blend -P $SK -- --profile game --tol 0.05 2>&1 | grep '@@JSON@@' | sed 's/.*@@JSON@@//' > $OUT/$n/qa.json
done
python3 check_gates.py gates/round-4.json $OUT cards/round-4
