#!/bin/bash
# sheets5.sh <shoot dir>: the look-2 sheets into round5/
cd /tmp/lsc; O=/mnt/project-files/living-sculpture-recipe-parts-001/round5; R=/mnt/project-files/living-sculpture-recipe-parts-001/final/renders; N=$1/all; mkdir -p $O/renders && cp $N/*.png $O/renders/
python3 cmp.py $O/1-static-vs-3a.jpg "Round 3A figure A=/mnt/project-files/drive-assets-2026-11-30/x/references/03a.png@88,62,252,518" "Look 1 (one shell)=$R/st-front.png" "Now (two pieces)=$N/st-front.png" "Now, three-quarter=$N/st-q.png" "Now, back=$N/st-back.png"
H=700 python3 cmp.py $O/2-horse-before-after.jpg "Look 1 horse stance=$R/close-horse.png" "Now, front=$N/close-horse.png" "Now, three-quarter=$N/close-horse-q.png"
python3 cmp.py $O/3-motion.jpg "Stand=$N/st-front.png" "Arms up=$N/raise.png" "Walk, phase 1=$N/walk0.png" "Walk, phase 2=$N/walk1.png" "Kneel clip=$N/kneel.png" "Horse=$N/horse.png"
python3 cmp.py $O/4-hem-dials.jpg "Hem as made=$N/st-front.png" "Hem lengthen 0.33=$N/DR6-front.png" "Hem 0.33 walking=$N/DR6-walk.png" "Hem shorten 0.45=$N/DR2-front.png" "Flare 0.04=$N/DR4-front.png" "Palette swap=$N/DR3-front.png"
python3 - $N $O <<'E'
import sys; from PIL import Image, ImageDraw, ImageFont
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',20); N,O=sys.argv[1]+'/',sys.argv[2]
fs=[('Walk stride: the thigh crosses','the front panel','walk1.png',(150,250,450,700)),('Kneel: the raised knee comes','out in front of the skirt','kneel.png',(150,380,450,830)),('Standing: no trousers','through the skirt','st-q.png',(150,250,450,700))]
c=Image.new('RGB',(930,500),'#f4efe8'); d=ImageDraw.Draw(c)
for k,(a,b,f,bx) in enumerate(fs):
    c.paste(Image.open(N+f).convert('RGB').crop(bx),(k*310,50)); d.text((k*310+4,2),a,fill='#2a2420',font=F); d.text((k*310+4,25),b,fill='#2a2420',font=F)
c.save(O+'/5-closeups.jpg',quality=88)
E
