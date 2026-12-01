#!/bin/bash
# run5.sh <outdir> : shoot every job file in jobs/r5 in a fresh page, 4 at a time
cd /tmp/lsc; OUT=$1; mkdir -p $OUT/all; export NODE_PATH=$(npm root -g) PAGE=ls.html
for f in jobs/r5/*.json; do n=$(basename $f .json); V="{\"DR_SPLIT\":\"a2trou2.glb\",\"DR_RECIPES\":$(cat recipes.json)${EXTRA}"; [[ $n == DR-red ]] && V="$V,\"DR_TROURED\":true"; V="$V}"
  LSCVARS="$V" node shoot.cjs $OUT/$n $f > $OUT/$n.log 2>&1 &
  while [ $(jobs -r | wc -l) -ge 4 ]; do sleep 1; done; done; wait
for d in $OUT/*/; do [[ $d == */all/ ]] && continue; cp $d*.png $OUT/all/ 2>/dev/null; done; ls $OUT/all | wc -l
