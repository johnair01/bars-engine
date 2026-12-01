"""The first hour's light, drawn as animation (pass wa-first-hour-1_2026-11-25; look wfh-first-slice-look-2).
Ported from the Calrunian Dojo's gen_dojo.py (bars #1029) so the Heaven Sect court's dojo room draws the same
lantern and banners. Light is Tiled tile animation, 4 frames, never a recolour (Wendell, wfh-first-slice-look-1).

draw(T, SP, gold, frame_ms, house_img) -> {'tiles': [Image], 'anim': {first_frame: [frame ids]}, 'first': {...}}
house_img is the 32 px house sheet, where the six stance banners are at tile (22 + k, 20) and (22 + k, 21)."""
import math
from PIL import Image


def draw(T, SP, GOLD, frame_ms, house_img):
    NF, DUR = 4, frame_ms
    tiles_lit, anim_lit = [], {}
    def add_frames(frames):
        first = len(tiles_lit); tiles_lit.extend(frames); anim_lit[first] = list(range(first, first + len(frames))); return first


    def px16(rows):
        """16x16 art from {(x,y): colour}, drawn up 2x with nearest neighbour as the contract asks."""
        im = Image.new('RGBA', (SP, SP), (0, 0, 0, 0)); p = im.load()
        for (x, y), c in rows.items(): p[x, y] = c + (255,)
        return im.resize((T, T), Image.NEAREST)


    OUTL, CAP, WOOD, RED = (70, 36, 18), (150, 60, 30), (110, 60, 30), (190, 50, 40)
    BODY_ROWS = {4: (5, 10), 5: (4, 11), 6: (3, 12), 7: (3, 12), 8: (3, 12), 9: (3, 12), 10: (4, 11), 11: (5, 10)}
    CORES = [(6, 9, 6, 9), (6, 9, 6, 8), (6, 9, 7, 9), (7, 9, 6, 9)]       # core x0,x1,y0,y1 per frame: the flame moves
    FILLS = [((255, 190, 70), (255, 238, 170)), ((250, 175, 60), (255, 228, 150)), ((255, 196, 80), (255, 244, 185)), ((246, 170, 56), (255, 232, 160))]


    def lantern_head(f):
        d = {}
        for x, y in ((7, 0), (8, 0), (7, 1), (8, 1)): d[(x, y)] = OUTL
        for y in (2, 3):
            for x in range(4, 12): d[(x, y)] = OUTL if (y == 2 or x in (4, 11)) else CAP
        mid, core = FILLS[f]
        for y, (x0, x1) in BODY_ROWS.items():
            for x in range(x0, x1 + 1):
                edge = x in (x0, x1) or y in (4, 11)
                d[(x, y)] = OUTL if edge else mid
        cx0, cx1, cy0, cy1 = CORES[f]
        for y in range(cy0, cy1 + 1):
            for x in range(cx0, cx1 + 1): d[(x, y)] = core
        for y in (12, 13):
            for x in range(4, 12): d[(x, y)] = OUTL if (y == 13 or x in (4, 11)) else CAP
        for y in (14, 15): d[(7, y)] = RED; d[(8, y)] = RED
        return px16(d)


    def lantern_post():
        d = {}
        for y in range(0, 14):
            d[(7, y)] = OUTL; d[(8, y)] = WOOD
        for y in (13, 14, 15):
            for x in range(4, 12): d[(x, y)] = OUTL if (y == 15 or x in (4, 11)) else WOOD
        return px16(d)


    def pulse(f, lo, hi):
        return int(lo + (hi - lo) * (0.5 + 0.5 * math.sin(2 * math.pi * f / NF)))


    def lit_banner(tile, k):
        px = tile.load(); out = Image.new('RGBA', tile.size, (0, 0, 0, 0)); o = out.load()
        for y in range(tile.height):
            for x in range(tile.width):
                if px[x, y][3]: continue
                if any(0 <= x + dx < tile.width and 0 <= y + dy < tile.height and px[x + dx, y + dy][3]
                       for dx in (-2, -1, 0, 1, 2) for dy in (-2, -1, 0, 1, 2)): o[x, y] = GOLD + (k,)
        for y in range(tile.height):
            for x in range(tile.width):
                r, g, b, a = px[x, y]
                if a: o[x, y] = (min(255, int(r * 1.15 + 25)), min(255, int(g * 1.1 + 15)), min(255, int(b * 0.9)), a)
        return out


    def pool(k):
        im = Image.new('RGBA', (T, T), (0, 0, 0, 0)); pp = im.load()
        for y in range(T):
            for x in range(T):
                dd = ((x - T / 2) ** 2 + ((y - T / 2) * 1.5) ** 2) ** 0.5
                if dd < T * 0.47: pp[x, y] = GOLD + (int(k * (1 - dd / (T * 0.47))) + 40,)
        return im


    def glow_tiles(f):
        amp = (215, 255, 175, 240)[f]; R = 1.5 * T
        big = Image.new('RGBA', (3 * T, 3 * T), (0, 0, 0, 0)); gp = big.load()
        for y in range(3 * T):
            for x in range(3 * T):
                dd = ((x - 1.5 * T) ** 2 + (y - 1.5 * T) ** 2) ** 0.5
                if dd < R: gp[x, y] = GOLD + (int(amp * (1 - dd / R) ** 1.1),)
        return [big.crop((cx * T, cy * T, cx * T + T, cy * T + T)) for cy in range(3) for cx in range(3)]


    FIRST = {}
    FIRST['lantern_head'] = add_frames([lantern_head(f) for f in range(NF)])
    FIRST['lantern_post'] = len(tiles_lit); tiles_lit.append(lantern_post())
    gl = [glow_tiles(f) for f in range(NF)]
    FIRST['glow'] = [add_frames([gl[f][i] for f in range(NF)]) for i in range(9)]
    for k in range(6):
        for r in range(2):
            src = house_img.crop(((22 + k) * T, (20 + r) * T, (23 + k) * T, (21 + r) * T))
            FIRST[('banner', k, r)] = add_frames([lit_banner(src, (210, 140, 80, 140)[f]) for f in range(NF)])
    FIRST['pool'] = add_frames([pool((170, 120, 70, 120)[f]) for f in range(NF)])
    return {'tiles': tiles_lit, 'anim': anim_lit, 'first': FIRST}
