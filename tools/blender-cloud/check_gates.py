"""Check a round's built places against gates/<round>.json. Usage: python3 check_gates.py gates/round-4.json OUTROOT cards/round-4
Reads OUTROOT/<name>/report.json, qa.json, and the room sizes in public/sect/heaven/rooms.json. Prints one line per rule,
exits 1 if any fails. It reads numbers only; it never looks at a picture."""
import json, sys, os
gates = json.load(open(sys.argv[1])); root = sys.argv[2]; cards = sys.argv[3]
rooms = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'public/sect/heaven/rooms.json')))
r6 = gates['round'].startswith('round-6'); fails = []; tot = 0; heights = {}
def chk(ok, msg):
    print(('PASS ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
for name, g in gates['places'].items():
    cp = os.path.join(cards, name + '.json')
    if not os.path.exists(cp): chk(False, f'{name}: card missing'); continue
    card = json.load(open(cp)); pc = card['pieces'][0]
    R = rooms[g['room']]
    chk(abs(R['Wd'] - g['Wd']) < 1e-6 and abs(R['D'] - g['D']) < 1e-6 and abs(R['Ht'] - g['Ht']) < 1e-6, f'{name}: gate numbers equal rooms.json {g["room"]}')
    chk(abs(pc['w'] - (g['Wd'] - 1)) <= 0.01 and abs(pc['d'] - (g['D'] - 1)) <= 0.01 and abs(pc['ph'] - (g['Ht'] - (0.06 if r6 else 0.7))) <= 0.01, f'R1 {name}: card w {pc["w"]} d {pc["d"]} ph {pc["ph"]}')
    chk(not pc.get('through') and not pc.get('openFront'), f'R8 {name}: closed shell')
    rp = os.path.join(root, name, 'report.json')
    if not os.path.exists(rp): chk(False, f'{name}: not built'); continue
    r = json.load(open(rp)); bx, by, bz = r['bounds_m']; heights[name] = bz
    chk(g['Wd'] + 0.6 <= bx <= g['Wd'] + (2.0 if r6 else 1.0) and g['D'] + 0.6 <= by <= g['D'] + (2.0 if r6 else 1.0), f'R2 {name}: {bx} x {by} m (want {g["Wd"]+0.6}..{g["Wd"]+1.0} x {g["D"]+0.6}..{g["D"]+1.0})')
    chk(g['Ht'] + 1.0 <= bz <= g['Ht'] + 3.2, f'R3 {name}: height {bz} m (want {g["Ht"]+1.0}..{g["Ht"]+3.2})')
    chk(r['triangles'] <= 15000 and r['parts'] <= 500, f'R4 {name}: {r["triangles"]} tris, {r["parts"]} parts'); tot += r['triangles']
    qp = os.path.join(root, name, 'qa.json')
    q = json.load(open(qp)) if os.path.exists(qp) else None
    chk(bool(q and q.get('pass') and not q.get('errors')), f'R5 {name}: QA ' + (f'pass={q.get("pass")} errors={len(q.get("errors", []))}' if q else 'missing'))
    ph = r.get('phone')
    if not ph: chk(False, f'R6 {name}: no phone render'); continue
    W, H = ph['frame']; x0, y0, x1, y1 = ph['bbox']
    wf = (x1 - x0 + 1) / W
    chk(0.35 <= wf <= 0.97 and (y1 - y0 + 1) >= (110 if r6 else 120) and x0 >= 4 and y0 >= 4 and x1 <= W - 5 and y1 <= H - 5, f'R6 {name}: phone silhouette {wf*100:.0f}% wide, {y1-y0+1} px tall, bbox {ph["bbox"]}')
chk(tot <= 110000, f'R4 round total {tot} tris')
els = [n for n in gates['places'] if n.startswith('elder-') and gates['places'][n]['Wd'] == 14 and n in heights]
for i, a in enumerate(els):
    for b in els[i + 1:]:
        dh = heights[a] - heights[b]; dr = gates['places'][a]['Ht'] - gates['places'][b]['Ht']
        chk(abs(dh - dr) <= 0.15, f'R7 {a} vs {b}: built {dh:+.2f} m, rooms {dr:+.2f} m')
if 'courts' in gates:
    import re
    lay = open(os.path.join(os.path.dirname(__file__), '..', '..', 'public/sect/heaven/layout.js')).read()
    cols = dict(re.findall(r"key: '(\w+)'.*?col: '(#\w+)'", lay))
    for n, face in gates['courts'].items():
        try: mark = json.load(open(os.path.join(cards, n + '.json')))['pieces'][0].get('dress', {}).get('mark')
        except Exception: mark = None
        chk(mark is not None and mark.lower() == cols.get(face, '').lower(), f'D3 {n}: mark {mark} vs {face} court {cols.get(face)}')
        gp = os.path.join(root, n, n + '.glb')
        chk(os.path.exists(gp) and os.path.getsize(gp) <= 2.5e6, f'D4 {n}: glb {os.path.getsize(gp) / 1e6:.2f} MB' if os.path.exists(gp) else f'D4 {n}: glb missing')
    ph = {n: json.load(open(os.path.join(root, n, 'report.json'))).get('phone', {}) for n in gates['courts'] if os.path.exists(os.path.join(root, n, 'report.json'))}
    for key, tag in (('mean_rgb', 'D1'), ('roof_rgb', 'D2')):
        ns = [n for n in ph if key in ph[n]]
        for i, a in enumerate(ns):
            for b in ns[i + 1:]:
                dist = sum((x - y) ** 2 for x, y in zip(ph[a][key], ph[b][key])) ** 0.5
                chk(dist >= 25, f'{tag} {a} vs {b}: colour distance {dist:.1f}')
if gates['round'].startswith('round-6'):
    for n, g in gates['places'].items():
        rp = os.path.join(root, n, 'report.json')
        if not os.path.exists(rp): continue
        r = json.load(open(rp)); w = r.get('walk'); card = json.load(open(os.path.join(cards, n + '.json')))
        chk(bool(w) and w['inside_vertices'] == 0, f'W1 {n}: {w and w["inside_vertices"]} built vertices inside the room box')
        chk(bool(w) and all(h == 0 for h in w['door_hits']) and all(d['w'] >= 1.6 and d['h'] >= 2.0 for d in w['doors']), f'W2 {n}: door hits {w and w["door_hits"]}, doors {[(d["w"], d["h"]) for d in card["pieces"][0].get("doors", [])]}')
        rd = rooms[g['room']]['doors']; cd = card['pieces'][0]['doors']; ok = len(rd) == len(cd)
        for dd, (side, lo, hi, _) in zip(cd, rd):
            cen = (lo + hi) / 2 - (g['Wd'] if side in ('S', 'N') else g['D']) / 2
            ok = ok and dd['side'] == side and abs(dd['c'] - cen) <= 0.01 and abs(dd['w'] - (hi - lo)) <= 0.01
        chk(ok, f'W3 {n}: card doors {[(d["side"], d["c"], d["w"]) for d in cd]} vs rooms.json {[(d[0], d[1], d[2]) for d in rd]}')
        bx, by, bz = r['bounds_m']
        chk(g['Wd'] + 0.6 <= bx <= g['Wd'] + 2.0 and g['D'] + 0.6 <= by <= g['D'] + 2.0 and g['Ht'] + 1.0 <= bz <= g['Ht'] + 3.2, f'W5 {n}: {bx} x {by} x {bz} m')
print('GATES', 'FAIL ' + str(len(fails)) if fails else 'ALL PASS'); sys.exit(1 if fails else 0)
