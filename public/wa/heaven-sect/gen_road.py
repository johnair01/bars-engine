"""The road to Your Village, drawn only from the accepted Heaven sect pieces.

Every tile placed here is a named fill or stamp from public/wa/heaven-sect/sect-base.json, the design language of
the court Wendell accepted (chh-court-first-hour-look-2, A). Plaques use that file's plaque style. Walkers come from
public/wa/woka: the East Elder's tall sheet, copied byte for byte. Nothing new is drawn.

The page is the live game `founder-road-quest` (https://bars-engine.vercel.app/live/founder-road-quest/index.html),
published through the Council Board's put_live_files; look row fdp-road-quest-look-2. This script writes road.png,
road-over.png (the over layer, so walkers pass under crowns and the torii lintel), atlas.png (the grown sprout and the
court's quest mark), elder.png and manifest.json (every piece and source hash).

player.png is not built here. It is the male starter disciple (STARTER_LOOKS in src/lib/wa/woka.ts) as the board's
compose_sprite answers it, sheet sha256 359dc47c2ee11ef52952b724c25640e171c2952d7497e67154b31e549f7a8f9d. A PIL stack
of the same parts differs from it by 112 outline pixels, so the page uses the composed sheet and this script records
only the recipe.

usage: python3 public/wa/heaven-sect/gen_road.py [out dir]      (default: ./founder-road-quest)
"""
import hashlib, json, os, random, shutil, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OUT = sys.argv[1] if len(sys.argv) > 1 else 'founder-road-quest'
HS = os.path.join(ROOT, 'public/wa/heaven-sect')
BASE = json.load(open(os.path.join(HS, 'sect-base.json')))
T, SP = 32, 16
W, H = 60, 12
rnd = random.Random(7)
os.makedirs(OUT, exist_ok=True)
sheet_cache = {}
used = {}


def sheet(name):
    if name not in sheet_cache:
        p = os.path.join(HS, 'tiles', name + '.png')
        sheet_cache[name] = Image.open(p).convert('RGBA')
        used[name] = hashlib.sha256(open(p, 'rb').read()).hexdigest()
    return sheet_cache[name]


ground = Image.new('RGBA', (W * T, H * T))
detail = Image.new('RGBA', (W * T, H * T))
over = Image.new('RGBA', (W * T, H * T))
taken = set()
pieces = []


def tile(sh, sx, sy):
    return sheet(sh).crop((sx * T, sy * T, sx * T + T, sy * T + T))


def fill(name, x0, y0, w, h):
    f = BASE['fills'][name]
    for y in range(y0, y0 + h):
        for x in range(x0, x0 + w):
            if 'tiles' in f:
                t = tile(f['sheet'], *rnd.choice(f['tiles']))
            else:
                bx, by = f['grid4']; t = tile(f['sheet'], bx + (x - x0) % 4, by + (y - y0) % 4)
            ground.paste(t, (x * T, y * T))
    pieces.append(('fill', name))


def free(name, x, y):
    s = BASE['stamps'][name]
    return all((x + dx, y + dy) not in taken and 0 <= x + dx < W and 0 <= y + dy < H
               for dx in range(s['w']) for dy in range(s['h']))


def stamp(name, x, y):
    s = BASE['stamps'][name]
    for dy in range(s['h']):
        for dx in range(s['w']):
            t = tile(s['sheet'], s['x'] + dx, s['y'] + dy)
            (over if dy < s.get('over_rows', 0) else detail).alpha_composite(t, ((x + dx) * T, (y + dy) * T))
            taken.add((x + dx, y + dy))
    pieces.append(('stamp', name))


def wall_ring(colour, x0, y0, w, h, gaps):
    c = BASE['walls'][colour]; n = BASE['walls']['nine']
    for y in range(y0, y0 + h):
        for x in range(x0, x0 + w):
            if not (x in (x0, x0 + w - 1) or y in (y0, y0 + h - 1)) or (x, y) in gaps: continue
            k = ('t' if y == y0 else 'b' if y == y0 + h - 1 else '') + ('l' if x == x0 else 'r' if x == x0 + w - 1 else '')
            tx, ty = n[k]
            detail.alpha_composite(tile(c['sheet'], c['ox'] + tx, c['oy'] + ty), (x * T, y * T))
    pieces.append(('wall', colour))


PQ = BASE['plaque']
font = ImageFont.truetype(PQ['font'], PQ['px'])


def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def plaque(text, x, y):
    """The court's plaque style (sect-base.json `plaque`), drawn at 16 px and doubled as gen_sect.py does."""
    tw = int(font.getlength(text)) + 8; wt = -(-tw // SP)
    im = Image.new('RGBA', (wt * SP, SP), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.fontmode = '1'
    d.rectangle([0, 2, wt * SP - 1, SP - 3], fill=hexrgb(PQ['wood']) + (255,), outline=hexrgb(PQ['edge']) + (255,))
    d.text(((wt * SP - tw) // 2 + 4, 3), text, font=font, fill=hexrgb(PQ['ink']) + (255,))
    over.alpha_composite(im.resize((im.width * 2, im.height * 2), Image.NEAREST), (x * T, y * T))
    for k in range(wt): taken.add((x + k, y))
    pieces.append(('plaque', text))
    return wt


# ---- ground: grass, the dirt road east to Your Village ----
fill('grass', 0, 0, W, H)
dirt = BASE['fills']['dirt']
for y in range(7, 10):
    for x in range(W):
        ground.paste(tile(dirt['sheet'], *dirt['tiles'][(x + y) % len(dirt['tiles'])]), (x * T, y * T))
        taken.add((x, y))
pieces.append(('fill', 'dirt'))

STOPS = {}
# 0. the East Elder's hall: an Elder's circle (tan wall, pale brick floor, the Diplomat's banner_4 on the north wall)
hx, hy, hw, hh = 1, 0, 11, 7
door = [(6, hy + hh - 1), (7, hy + hh - 1), (8, hy + hh - 1)]
fill('brick_pale', hx + 1, hy + 1, hw - 2, hh - 2)
fill('paving', 6, hy + hh - 1, 3, 1)
wall_ring('tan', hx, hy, hw, hh, set(door))
for x in range(hx, hx + hw):
    for y in range(hy, hy + hh): taken.add((x, y))
stamp('banner_4', 7, 1)
stamp('plant_pot', 2, 4); stamp('plant_pot', 10, 4)
stamp('bookshelf', 3, 1)
plaque('East Elder', 2, 6)
STOPS[0] = 7
# 1. Wendell's notice: the court's mission board pieces
stamp('board_sign', 17, 6); stamp('board_shelf', 18, 5); stamp('board_sign_b', 19, 6)
plaque("Wendell's Notice", 15, 4)
STOPS[1] = 18
# 2. the four signs: four of the court's School banners on the roadside, in their element colours
SIGN_BANNERS = ['banner_4', 'banner_6', 'banner_3', 'banner_2']   # wood green, water teal, earth gold, fire red
SIGN_X = [26, 28, 30, 32]
for b, x in zip(SIGN_BANNERS, SIGN_X): stamp(b, x, 5)
plaque('The Four Signs', 26, 4)
STOPS[2] = 29
# 3. the step stone: the scholar rock draws nothing in the drawn-up nature sheet, so a cobbled paving square stands in
fill('paving', 39, 8, 2, 1)
STOPS[3] = 40
# 4. the weather stop: no pool in the pack; the seated sage holding the water-blue pearl stands in for it,
#    beside the player's own bed (soil with a sprout) and a neighbour's taller bed across the road
stamp('sage_statue', 48, 4)
fill('soil', 46, 5, 1, 2)
stamp('sprout', 46, 5); stamp('sprout', 46, 6)
fill('soil', 47, 10, 3, 1)
stamp('cabbage', 47, 10); stamp('pumpkin', 48, 10); stamp('cabbage', 49, 10)
STOPS[4] = 49
BED = [(46, 5), (46, 6)]
# 5. the gate of Your Village
stamp('torii', 56, 7)
plaque('Your Village', 55, 4)
stamp('jar', 55, 6); stamp('jar', 59, 6)
STOPS[5] = 57

# ---- the grove: the court's border pieces along the top and bottom edges, open where a stop stands ----
for x in range(0, W, 3):
    choice = rnd.choice(['plum', 'round_tree', 'pine', 'bamboo_tall', 'round_tree'])
    y = 0 if choice != 'bamboo_tall' else 1
    if free(choice, x, y) and all(free(choice, x + dx, y) for dx in (0,)): stamp(choice, x, y)
for x in range(0, W, 2):
    choice = rnd.choice(['bush', 'fern', 'round_tree', 'bush'])
    y = 10 if choice != 'round_tree' else 10
    if free(choice, x, y): stamp(choice, x, y)
for (x, y) in [(14, 3), (23, 2), (36, 4), (43, 3), (53, 2)]:
    if free('bush', x, y): stamp('bush', x, y)

road = ground.copy(); road.alpha_composite(detail); road.alpha_composite(over)
road.save(os.path.join(OUT, 'road.png'))
# the over layer alone, so walkers pass under tree crowns and the torii lintel
over.save(os.path.join(OUT, 'road-over.png'))

# ---- small atlas: the bed's grown sprout and the court's quest mark (4 frames) ----
atlas = Image.new('RGBA', (6 * T, T))
s = BASE['stamps']['sprout_b']; atlas.alpha_composite(tile(s['sheet'], s['x'], s['y']), (0, 0))
s = BASE['stamps']['sprout']; atlas.alpha_composite(tile(s['sheet'], s['x'], s['y']), (T, 0))
qm = sheet('questmark')
atlas.alpha_composite(qm, (2 * T, 0))
atlas.save(os.path.join(OUT, 'atlas.png'))

# ---- walkers ----
elder = os.path.join(ROOT, 'public/wa/woka/sheets-tall/sect/diplomat.png')
shutil.copyfile(elder, os.path.join(OUT, 'elder.png'))
parts = ['body/male-skin3.png', 'hair/topknot-black.png', 'clothes/robe-argyra.png']

sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
manifest = {
    'size_tiles': [W, H], 'tile': T, 'stops_x_tiles': STOPS, 'bed': BED, 'sign_x': SIGN_X,
    'pieces': sorted(set(f'{a}:{b}' for a, b in pieces)),
    'tile_sheets_sha256': used,
    'elder': {'path': 'public/wa/woka/sheets-tall/sect/diplomat.png', 'sha256': sha(elder)},
    'player': {'recipe': ['wa:body:sect-male-skin3', 'wa:hair:sect-topknot-black', 'wa:clothes:sect-robe-argyra'],
               'composed_by': 'compose_sprite (tall)',
               'sheet_sha256': '359dc47c2ee11ef52952b724c25640e171c2952d7497e67154b31e549f7a8f9d',
               'parts_sha256': {p: sha(os.path.join(ROOT, 'public/wa/woka/sect-parts', p)) for p in parts}},
    'sect_base_sha256': sha(os.path.join(HS, 'sect-base.json')),
}
json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
print(json.dumps(manifest, indent=1))
