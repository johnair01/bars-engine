#!/usr/bin/env python3
"""Three rounds against the reference before Wendell looks (record opencv-three-rounds-before-review-ruling-20270101-001).

  python3 scripts/looks/rounds.py start DIR --reference concept.png --now build.png
  python3 scripts/looks/rounds.py round DIR --changed "the light sits on the person" --now build-2.png
  python3 scripts/looks/rounds.py close DIR          the fields for the look row, and the pictures to store first
  python3 scripts/looks/rounds.py stamp picture.png  marks a picture nobody compared: NOT CHECKED

Each round sets the picture before and the picture after beside the reference and reads both with OpenCV. A change that
moves away from the reference is put back: best.png stays the closer one and the round does not count. Keep it anyway with
--on-purpose "why", when your eye says the reading is wrong. Photograph the build from the reference's own angle; --crop and
--crop-reference (x,y,w,h) cut both down to the same subject.

The sheet he sees has no numbers and no marks: he judges it with his own eyes. marks-N.jpg is the back of the sheet, for the
one doing the work. With --private the row names each picture by its hash, and the pictures stay off the public board.
"""
import argparse, hashlib, json, shutil, sys
from pathlib import Path
import cv2
import numpy as np

URL = 'https://bars-engine.vercel.app/board/stills/sha/'
TALL, LEAST, INK, PAPER = 640, 3, (226, 234, 238), (26, 24, 22)


def load(path):
    im = cv2.imread(str(path))
    if im is None: sys.exit(f'{path} does not open as a picture')
    return im


def cut(im, box):
    if not box: return im
    x, y, w, h = box
    out = im[y:y + h, x:x + w]
    if not out.size: sys.exit(f'the crop {box} falls outside the picture')
    return out


def tall(im, h=TALL): return cv2.resize(im, (max(1, round(im.shape[1] * h / im.shape[0])), h), interpolation=cv2.INTER_AREA if im.shape[0] > h else cv2.INTER_CUBIC)


def onto(ref, im):
    """the picture at the reference's height, centred on its width, then slid the few pixels that line them up"""
    r, a = tall(ref), tall(im)
    w, x = r.shape[1], a.shape[1]
    if x < w: a = cv2.copyMakeBorder(a, 0, 0, (w - x) // 2, w - x - (w - x) // 2, cv2.BORDER_REPLICATE)
    elif x > w: a = a[:, (x - w) // 2:(x - w) // 2 + w]
    g = lambda q: cv2.GaussianBlur(cv2.cvtColor(q, cv2.COLOR_BGR2GRAY), (0, 0), 3).astype(np.float32)
    (dx, dy), sure = cv2.phaseCorrelate(g(r), g(a), cv2.createHanningWindow((w, TALL), cv2.CV_32F))
    if sure > .1 and abs(dx) < w * .06 and abs(dy) < TALL * .06:
        a = cv2.warpAffine(a, np.float32([[1, 0, -dx], [0, 1, -dy]]), (w, TALL), borderMode=cv2.BORDER_REPLICATE)
    return r, a


def apart(ref, im):
    """how far apart, place by place: colour and light after a soft blur, and where the edges fall"""
    r, a = onto(ref, im)
    lab = lambda q, s: cv2.cvtColor(cv2.GaussianBlur(q, (0, 0), s).astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
    edge = lambda q: cv2.GaussianBlur(np.hypot(cv2.Sobel(g := cv2.cvtColor(q, cv2.COLOR_BGR2GRAY).astype(np.float32), cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)), (0, 0), 4) / 8
    colour = sum(np.linalg.norm(lab(r, s) - lab(a, s), axis=2) for s in (3, 12)) / 2
    return colour + np.abs(edge(r) - edge(a)) * .5


def words(text, w, size=.62):
    """one strip of text that always fits its column"""
    k = size
    while k > .3 and cv2.getTextSize(text, 0, k, 1)[0][0] > w - 16: k -= .03
    s = np.full((40, w, 3), PAPER, np.uint8)
    cv2.putText(s, text, (8, 27), 0, k, INK, 1, cv2.LINE_AA)
    return s


def sheet(path, panels, foot):
    """the reference first, then the work in order, side by side"""
    gap, cols = np.full((TALL + 40, 12, 3), PAPER, np.uint8), []
    for name, im in panels:
        q = tall(im)
        cols += [np.vstack([words(name, q.shape[1]), q]), gap]
    row = np.hstack(cols[:-1])
    cv2.imwrite(str(path), np.vstack([row, words(foot, row.shape[1])]), [cv2.IMWRITE_JPEG_QUALITY, 92])


def marks(path, ref, im):
    """the back of the sheet: the places that differ most"""
    _, a = onto(ref, im)
    d = cv2.GaussianBlur(apart(ref, im), (0, 0), 9)
    m = (d > max(np.percentile(d, 90), 6)).astype(np.uint8)
    found, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in sorted(found, key=cv2.contourArea, reverse=True)[:6]:
        (x, y), r = cv2.minEnclosingCircle(c)
        cv2.circle(a, (int(x), int(y)), int(min(r, TALL / 5)) + 6, (60, 220, 255), 3, cv2.LINE_AA)
    cv2.imwrite(str(path), a, [cv2.IMWRITE_JPEG_QUALITY, 90])


def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def keep(src, to):
    suffix = Path(src).suffix.lower()
    if suffix not in ('.png', '.jpg', '.jpeg', '.webp'): sys.exit(f'{src}: a png, jpg or webp')
    to = to.with_suffix(suffix)
    shutil.copy(src, to)
    return to.name


def read(d): return json.loads((d / 'rounds.json').read_text()) if (d / 'rounds.json').exists() else sys.exit(f'no rounds in {d}: run start first')
def write(d, j): (d / 'rounds.json').write_text(json.dumps(j, indent=1))
def box(t): return [int(v) for v in t.split(',')] if t else None


def start(a):
    d = Path(a.dir); d.mkdir(parents=True, exist_ok=True)
    if (d / 'rounds.json').exists(): sys.exit(f'{d} already holds rounds')
    load(a.reference); load(a.now)
    j = dict(reference=keep(a.reference, d / 'reference'), start=keep(a.now, d / 'start'), crop=box(a.crop), crop_reference=box(a.crop_reference), rounds=[], put_back=[])
    if sha(d / j['reference']) == sha(d / j['start']): sys.exit('the reference and the build are the same picture')
    j['best'] = j['start']; write(d, j)
    marks(d / 'marks-0.jpg', cut(load(d / j['reference']), j['crop_reference']), cut(load(d / j['start']), j['crop']))
    print(f'Started. Look at {d}/marks-0.jpg, pick one place, change it, then run round.')


def one(a):
    d = Path(a.dir); j = read(d); n = len(j['rounds']) + 1
    was, new = d / j['best'], Path(a.now)
    load(new)
    if sha(was) == sha(new): sys.exit('Nothing changed since the last picture, so this does not count.')
    ref = cut(load(d / j['reference']), j['crop_reference'])
    A, B = (cut(load(p), j['crop']) for p in (was, new))
    a0, b0 = apart(ref, A), apart(ref, B)
    if b0.mean() > a0.mean() and not a.on_purpose:
        j['put_back'].append(dict(changed=a.changed, sha256=sha(new))); write(d, j)
        shutil.copy(was, d / ('best' + was.suffix))
        print(f'PUT BACK: "{a.changed}" moved away from the reference. {d}/best{was.suffix} is the closer one, and the round does not count.')
        sys.exit(3)
    name = keep(new, d / f'round-{n}')
    j['rounds'].append(dict(changed=a.changed, before=j['best'], after=name, sheet=f'sheet-{n}.jpg', **({'on_purpose': a.on_purpose} if a.on_purpose else {})))
    j['best'] = name
    shutil.copy(d / name, d / ('best' + Path(name).suffix))
    panels = [('Reference', ref), ('Before', cut(load(d / j['start']), j['crop']))] + [(f'{i}. {r["changed"]}', cut(load(d / r['after']), j['crop'])) for i, r in enumerate(j['rounds'], 1)]
    sheet(d / f'sheet-{n}.jpg', panels, f'Compared with OpenCV, {n} {"round" if n == 1 else "rounds"}')
    marks(d / f'marks-{n}.jpg', ref, B); write(d, j)
    print(f'Round {n} counts. Open {d}/sheet-{n}.jpg and judge it with your own eyes.' + ('' if n >= LEAST else f' {LEAST - n} more before he sees it.'))


def close(a):
    d = Path(a.dir); j = read(d)
    if len(j['rounds']) < LEAST: sys.exit(f'{len(j["rounds"])} of {LEAST} rounds. He does not see it yet.')
    ref = lambda f: f'sha256:{sha(d / f)}' if a.private else f'{URL}{sha(d / f)}{Path(f).suffix}'
    rounds = [dict(before=ref(r['before']), after=ref(r['after']), sheet=ref(r['sheet']), changed=r['changed'], **({'on_purpose': r['on_purpose']} if 'on_purpose' in r else {})) for r in j['rounds']]
    row = dict(about='asset', reference=ref(j['reference']), rounds=rounds)
    if not a.private: row['still'] = rounds[-1]['sheet']
    files = list(dict.fromkeys([j['reference'], j['start'], *(r[k] for r in j['rounds'] for k in ('after', 'sheet'))]))
    print(json.dumps(dict(row=row, store=[] if a.private else [str(d / f) for f in files]), indent=1))


def stamp(a):
    im = load(a.picture); h, w = im.shape[:2]; k = max(.5, w / 900)
    for y in range(int(h * .15), h, max(60, h // 4)):
        for x in range(int(w * .05), w, max(200, w // 2)):
            for colour, t in (((0, 0, 0), 6), ((60, 60, 255), 2)): cv2.putText(im, 'NOT CHECKED', (x, y), 0, k, colour, max(1, round(t * k)), cv2.LINE_AA)
    out = Path(a.picture).with_name(Path(a.picture).stem + '-not-checked.jpg'); cv2.imwrite(str(out), im); print(out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); s = p.add_subparsers(required=True)
    q = s.add_parser('start'); q.add_argument('dir'); q.add_argument('--reference', required=True); q.add_argument('--now', required=True); q.add_argument('--crop'); q.add_argument('--crop-reference'); q.set_defaults(go=start)
    q = s.add_parser('round'); q.add_argument('dir'); q.add_argument('--changed', required=True); q.add_argument('--now', required=True); q.add_argument('--on-purpose'); q.set_defaults(go=one)
    q = s.add_parser('close'); q.add_argument('dir'); q.add_argument('--private', action='store_true'); q.set_defaults(go=close)
    q = s.add_parser('stamp'); q.add_argument('picture'); q.set_defaults(go=stamp)
    a = p.parse_args(); a.go(a)


if __name__ == '__main__': main()
