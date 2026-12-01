#!/bin/bash
# runh.sh <outroot> name='{"DR_CLOTH":{...}}' ... : one fresh page per config
cd /tmp/lsc; R=$1; shift; export NODE_PATH=$(npm root -g) PAGE=ls.html
for kv in "$@"; do n=${kv%%=*}; x=${kv#*=}; V="{\"DR_SPLIT\":\"a2trou2.glb\",\"DR_RECIPES\":$(cat recipes.json)"; [ -n "$x" ] && V="$V,${x:1:-1}"; V="$V}"
  LSCVARS="$V" node shoot.cjs $R/$n jobs/h/t.json > $R/$n.log 2>&1 &
  while [ $(jobs -r | wc -l) -ge 4 ]; do sleep 1; done; done; wait
for kv in "$@"; do n=${kv%%=*}; echo "== $n"; grep '^hem' $R/$n.log; grep -i 'error' $R/$n.log | head -3; done
