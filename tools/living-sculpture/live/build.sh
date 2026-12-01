#!/bin/bash
# build.sh <out dir>: the live copy for https://bars-engine.vercel.app/live/vesper-a2/ (the cultivation kit and the UAL
# clips are imported from the site by absolute URL; the three GLBs come from the project files, see ../README.md)
O=$1; H=$(cd "$(dirname "$0")/.." && pwd); B=https://bars-engine.vercel.app; mkdir -p $O
sed -e "s#from './cult/#from '$B/between/cult/#" -e "s#from './sect/cult/#from '$B/sect/cult/#" -e "s#import('./sect/cult/#import('$B/sect/cult/#" -e "s#loadLib('sect/cult/ual.glb')#loadLib('$B/sect/cult/ual.glb')#" $H/ls.js > $O/ls.js
cp $H/lsparts.js $H/mods.js $H/recipes.json $H/live/index.html $H/live/play.js $O/
grep -n "'\./\(cult\|sect\)" $O/ls.js && echo "relative import left" || true
