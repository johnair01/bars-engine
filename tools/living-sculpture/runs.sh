#!/bin/bash
# runs.sh <outdir> <jobdir> [extra json fields]: every job file in its own page, 4 at a time
cd /tmp/lsc; OUT=$1; mkdir -p $OUT/all; export NODE_PATH=$(npm root -g) PAGE=ls.html
for f in $2/*.json; do n=$(basename $f .json); V="{\"DR_SPLIT\":\"a2trou2.glb\",\"DR_RECIPES\":$(cat recipes.json)${3}}"
  LSCVARS="$V" node shoot.cjs $OUT/$n $f > $OUT/$n.log 2>&1 &
  while [ $(jobs -r | wc -l) -ge 4 ]; do sleep 1; done; done; wait
for d in $OUT/*/; do [[ $d == */all/ ]] && continue; cp $d*.png $OUT/all/ 2>/dev/null; done; grep -h "rror\|bones\|solve" $OUT/*.log | sort | uniq -c | head -20
