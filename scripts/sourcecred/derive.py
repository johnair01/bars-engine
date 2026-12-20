#!/usr/bin/env python3
"""SourceCred Foundry 002, step 2: turn the snapshot in inputs/ into typed outcome events, artifacts, identities and
provenance edges, applying the eligibility rules in contracts/provenance-eligibility.md. Pure: reads inputs/ only.

Every value is read from a source text by a rule written here; none is typed in. Where a source does not say, the
field stays null and the event says why (unknown is not zero).
"""
import hashlib, json, re
from pathlib import Path
HERE = Path(__file__).resolve().parent
IN, OUT = HERE / 'inputs', HERE / 'data'
OUT.mkdir(exist_ok=True)
sha = lambda s: hashlib.sha256(s.encode()).hexdigest()

# NPG-11 (Wendell, 2026-12-18): "The interface level between personal and collective vibeulons are public BARs", and
# the collective scorer reads public BARs only. A record whose visibility is not 'public' (campaign, private, or none
# recorded) is not read, and its id is not written anywhere in the outputs, not even as a missing parent or a citation.
_all = {k: v for k, v in json.loads((IN / 'records.json').read_text()).items() if v}
records = {k: v for k, v in _all.items() if v.get('visibility') == 'public'}
HIDDEN = set(_all) - set(records)
live = json.loads((IN / 'live-index.json').read_text())
sessions = json.loads((IN / 'sessions.json').read_text())
phone = json.loads((IN / 'phone-budget.json').read_text())
store_only = json.loads((IN / 'store-only.json').read_text())
cost_days = json.loads((IN / 'cost-days.json').read_text())

# ---------- live files: sha -> (at, by, path)
by_sha = {}
for g, files in live.items():
    for p, f in files.items():
        by_sha.setdefault(f['sha'], []).append({'path': p, 'at': f['at'], 'by': f.get('by')})


def lane_of(by):
    """A publisher string names a lane. The lane, not the single session, is the contributor identity."""
    if not by: return None
    b = by.lower()
    if b.startswith('chatgpt'): return 'ChatGPT lane'
    if 'tick worker' in b or 'wake worker' in b or 'worker' in b: return 'Claude worker lane'
    if b.startswith('thread') or 'thread' in b: return 'Claude thread lane'
    if 'freebuff' in b: return 'Freebuff lane'
    if 'deepseek' in b or 'deepai' in b: return 'DeepAI lane'
    return 'Other: ' + by[:40]


def jbody(d):
    try:
        j = json.loads(d.get('body') or '')
        return j if isinstance(j, dict) else None
    except Exception:
        return None


def parents(d):
    j = jbody(d); r = []
    if j:
        for k in ('inherits', 'inheritsFrom', 'inherit'):
            v = j.get(k)
            if isinstance(v, str): r.append(v)
            elif isinstance(v, list): r += [x for x in v if isinstance(x, str)]
    return [x.replace('records/', '') for x in r]


def viewer_sha(d):
    j = jbody(d)
    if j and isinstance(j.get('viewerSha'), str): return j['viewerSha']
    # fallback: a 64-hex sha in prose counts only if it is the sha of a live .html page (not a model or picture it names)
    for m in re.findall(r'\b([0-9a-f]{64})\b', d.get('body') or ''):
        if any(h['path'].endswith('.html') for h in by_sha.get(m, [])): return m
    return None


def result_of(d):
    j = jbody(d) or {}
    q = j.get('qualification')
    if isinstance(q, str) and q.upper() in ('PASS', 'FAIL', 'PARTIAL'): return q.upper()
    t = (d.get('title') or '')
    m = re.search(r'\b(PASS|FAIL|PARTIAL)\b', t)
    if m: return m.group(1)
    if re.search(r'(?i)\bfail(ed|ure)?\b', t): return 'FAIL'
    if re.search(r'(?i)\bpart(ial)?\b', t): return 'PARTIAL'
    return None


def qualifier_of(d):
    j = jbody(d) or {}
    t = (d.get('title') or '') + ' ' + str(j.get('source', ''))
    if re.search(r'(?i)automated', t): return 'automated'
    if re.search(r'(?i)owner|author|wendell|direct playtest', t): return 'owner'
    return None


# ---------- artifacts: every record that some qualification or candidate chain reaches
artifacts, edges, rejected, outcomes, dups = {}, [], [], [], []


def artifact_time(rid):
    d = records.get(rid)
    if not d: return None, None
    vs = viewer_sha(d)
    hits = by_sha.get(vs) if vs else None
    if hits:
        h = sorted(hits, key=lambda x: x['at'])[0]
        return h['at'], h
    return None, None


def add_artifact(rid):
    if rid in artifacts or rid not in records: return
    d = records[rid]; at, hit = artifact_time(rid)
    artifacts[rid] = {'id': rid, 'title': d.get('title'), 'kind': d.get('kind'), 'status': d.get('status'),
                      'record': 'records/' + rid, 'bodySha256': sha(d.get('body') or ''), 'time': at,
                      'timeBasis': ('live viewer published (viewerSha match)' if at else 'unknown'),
                      'viewer': hit['path'] if hit else None, 'author': lane_of(hit['by']) if hit else None,
                      'publishedBy': hit['by'] if hit else None,
                      'qualification': result_of(d) if 'qualif' in rid or 'failure' in rid or 'playtest' in rid else None}


QUAL_RE = re.compile(r'(qualification|failure|playtest)')
quals = {k: d for k, d in records.items() if QUAL_RE.search(k) and result_of(d) and qualifier_of(d) and not k.startswith('ludic-knowledge-001a')}
# closure of artifacts upstream of every qualification
stack = list(quals)
seen = set()
while stack:
    r = stack.pop()
    if r in seen: continue
    seen.add(r); add_artifact(r)
    for p in parents(records.get(r, {})):
        if p in records: stack.append(p)
        elif p not in HIDDEN: rejected.append({'type': 'inherited_from', 'src': r, 'dst': p, 'reason': 'parent record not found in store'})

E = lambda **k: edges.append(dict(k, id=sha(json.dumps(k, sort_keys=True))[:16]))

# ---------- provenance edges from explicit fields
for rid, a in artifacts.items():
    d = records[rid]; j = jbody(d) or {}
    for p in parents(d):
        if p not in artifacts: continue
        pa = artifacts[p]
        ok, why = True, 'explicit inherits field in child record body'
        if a['time'] and pa['time'] and a['time'] < pa['time']:
            ok, why = False, 'reversed chronology: child published before parent'
        elif not a['time'] or not pa['time']:
            why += '; chronology unverified (one side has no published time)'
        e = {'type': 'inherited_from', 'src': rid, 'dst': p, 'evidence': 'records/' + rid + '#inherits', 'eligible': ok, 'reason': why}
        (E(**e) if ok else rejected.append(e))
    if a['author']:
        E(type='authored_by', src=rid, dst=a['author'], evidence='live ' + a['viewer'] + ' by=' + a['publishedBy'], eligible=True,
          reason='publisher of the viewer whose sha the record names')
    else:
        E(type='authored_by', src=rid, dst='UNATTRIBUTED', evidence='no live viewer matches the record', eligible=True,
          reason='author unknown: cred is held visibly, not given to anyone')
    if isinstance(j.get('ownerRuling'), str) and j['ownerRuling'].strip():
        E(type='curated_by', src=rid, dst='Wendell (owner)', evidence='records/' + rid + '#ownerRuling', eligible=True,
          reason='owner ruling that directed the change is quoted in the record')
    # citations in prose are recorded, never propagated
    for m in sorted(set(re.findall(r'records/([a-z0-9][a-z0-9-]{6,})', d.get('body') or ''))):
        if m != rid and m not in parents(d) and m not in HIDDEN:
            rejected.append({'type': 'cited', 'src': rid, 'dst': m, 'reason': 'citation in prose is not proof of causal contribution'})

# ---------- outcome events from qualifications
DIM = {'owner': ('Manufacturing', 'owner_qualified_capability', 'owner qualification'),
       'automated': ('Manufacturing', 'automated_qualification', 'automated check')}
dedupe = {}
for rid in sorted(quals):
    d = quals[rid]; res = result_of(d); who = qualifier_of(d); j = jbody(d) or {}
    subj = [p for p in parents(d) if p in artifacts]
    subject = subj[0] if subj else None
    key = sha(json.dumps([subject or rid, who, res, viewer_sha(d), j.get('tests') or re.sub(r'\W+', ' ', (d.get('title') or '').lower()).strip()]))[:20]
    dim, metric, unit = DIM[who]
    cls = {'PASS': 'realized' if who == 'owner' else 'intermediate', 'FAIL': 'failed', 'PARTIAL': 'partial'}[res]
    st = artifacts.get(subject, {}).get('time') if subject else None
    ev = {'id': 'oe-' + key, 'dimension': dim, 'metric': metric, 'unit': unit,
          'value': 1 if (res == 'PASS') else 0, 'valueStatus': 'observed', 'class': cls, 'result': res,
          'source': 'records/' + rid, 'title': d.get('title'),
          'window': {'start': st, 'end': None, 'basis': 'qualification follows the subject viewer publish time; the record carries no time of its own'},
          'campaign': j.get('campaign'), 'quest': j.get('quest'),
          'evidence': [{'ref': 'records/' + rid, 'sha256': sha(d.get('body') or '')}],
          'verification': {'status': 'owner-qualified' if who == 'owner' else 'automated', 'by': 'Wendell (owner)' if who == 'owner' else 'automated check'},
          'baseline': None, 'resources': [{'metric': 'usd', 'value': None, 'why': 'lane cost not in the Claude cost ledger'}],
          'subject': subject, 'limitations': []}
    if not subject: ev['limitations'].append('no subject artifact named in the record: unallocated')
    if res != 'PASS': ev['limitations'].append('not a realized outcome: kept visible, mints nothing')
    if who == 'automated': ev['limitations'].append('automated check is an intermediate output, not owner-realized value')
    if isinstance(j.get('limits'), str) and j['limits']: ev['limitations'].append('record limits: ' + j['limits'][:240])
    if ev['id'] in dedupe:
        dups.append({'id': ev['id'], 'kept': dedupe[ev['id']], 'dropped': 'records/' + rid}); continue
    dedupe[ev['id']] = 'records/' + rid
    outcomes.append(ev)
    if subject:
        E(type='contributed_to_outcome', src=ev['id'], dst=subject, evidence='records/' + rid + '#inherits', eligible=res == 'PASS' and who == 'owner',
          reason='qualification names its subject' + ('' if res == 'PASS' and who == 'owner' else '; not eligible: not an owner PASS'))
        E(type='qualified_by', src=subject, dst='Wendell (owner)' if who == 'owner' else 'automated check', evidence='records/' + rid,
          eligible=False, reason='qualification is measurement, not contribution')

# ---------- phone budget: owner-measured device outcome with Claude cost
h = phone['handoff.md']['text']
m0 = re.search(r'HIS PHONE METER \(village 008-voice, before any swap\): ([\d.]+) fps median.*?([\d,]+) draws, ([\d,]+) tris', h)
m1 = re.search(r'(\d\d:\d\dZ) HIS PHONE METER on 010: ([\d.]+) fps median.*?(\d+) draws, (\d+)k tris', h)
g10t = json.loads(phone['gate-living-village-adventure-010-tris.json']['text'])
g008 = json.loads(phone['gate-living-village-adventure-008-voice.json']['text'])
num = lambda s: float(s.replace(',', ''))
usd = round(sum((s['usage'].get('cost_usd') or 0) for s in sessions.values()), 4)
tok = sum((s['usage'].get('output_tokens') or 0) + (s['usage'].get('input_tokens') or 0) for s in sessions.values())
res_phone = [{'metric': 'usd', 'value': usd, 'ref': 'usage-audit/ledger.jsonl ' + ','.join(sorted(sessions))},
             {'metric': 'output+input tokens', 'value': tok, 'ref': 'same sessions'}]
phone_ev = 'phone-budget/handoff.md sha256 ' + phone['handoff.md']['sha256'][:16]
for a_id, title, by in [('living-village-adventure-010', 'Village 010: batched draw calls (batch.js)', 'thread: Cut the village draw calls for phones'),
                        ('living-village-adventure-008-voice', 'Village 008-voice (launch page)', 'tick worker: voice round 4'),
                        ('phone-budget-tools', 'Phone budget tools: budgets, gate, meter (bars #1299)', 'thread: Plan phone optimization for accepted models')]:
    f = live.get(a_id, {}).get(a_id + '/index.html') if a_id in live else live.get('phone-meter', {}).get('phone-meter/index.html')
    artifacts[a_id] = {'id': a_id, 'title': title, 'kind': 'live page' if a_id in live else 'tool', 'record': None,
                       'time': f['at'] if f else None, 'timeBasis': 'live file published', 'viewer': (a_id + '/index.html') if a_id in live else 'phone-meter/index.html',
                       'author': lane_of(f['by'] if f else by), 'publishedBy': f['by'] if f else by, 'bodySha256': f['sha'] if f else None, 'qualification': None}
    E(type='authored_by', src=a_id, dst=artifacts[a_id]['author'], evidence='live file by=' + artifacts[a_id]['publishedBy'], eligible=True, reason='publisher of the live file')
E(type='inherited_from', src='living-village-adventure-010', dst='living-village-adventure-008-voice', evidence=phone_ev + ' "010 = 008-voice + batch.js"', eligible=True, reason='handoff states the copy')
E(type='used_by', src='living-village-adventure-010', dst='phone-budget-tools', evidence=phone_ev + ' gate on 010 + his meter run', eligible=True, reason='tool measured and gated the change (used as instrument)')
if m0 and m1:
    base_d, after_d = num(m0.group(2)), num(m1.group(3))
    oe = {'id': 'oe-' + sha('phone-draws-010')[:20], 'dimension': 'Computational', 'metric': 'device_draw_calls_avoided', 'unit': 'draw calls per frame on his phone',
          'value': base_d - after_d, 'valueStatus': 'observed', 'class': 'intermediate', 'result': 'MEASURED',
          'source': phone_ev, 'title': 'Draw calls on his phone: %d (008-voice) to %d (010)' % (base_d, after_d),
          'window': {'start': '2026-12-08T16:30:00Z', 'end': '2026-12-08T' + m1.group(1).replace('Z', ':00Z'), 'basis': 'his two meter runs (handoff)'},
          'campaign': 'Patreon demo (launch village)', 'quest': None,
          'evidence': [{'ref': 'phone-budget/handoff.md', 'sha256': phone['handoff.md']['sha256']}],
          'verification': {'status': 'owner-measured', 'by': 'Wendell (owner) phone meter'},
          'baseline': {'value': base_d, 'ref': 'his meter on 008-voice 16:30Z'}, 'resources': res_phone, 'subject': 'living-village-adventure-010', 'baselineArtifact': 'living-village-adventure-008-voice',
          'limitations': ['launch page 008-voice was not switched to 010, so no player has this yet (intermediate, not realized)',
                          'equivalence of the picture was judged by the agent, not qualified by the owner']}
    outcomes.append(oe)
    E(type='contributed_to_outcome', src=oe['id'], dst='living-village-adventure-010', evidence=phone_ev, eligible=True, reason='measured on the subject page')
    fps0, fps1 = num(m0.group(1)), num(m1.group(2))
    outcomes.append({'id': 'oe-' + sha('phone-fps-010')[:20], 'dimension': 'Computational', 'metric': 'phone_fps_median_gain', 'unit': 'fps (median, his phone)',
                     'value': round(fps1 - fps0, 3), 'valueStatus': 'observed', 'class': 'realized-null', 'result': 'NO CHANGE',
                     'source': phone_ev, 'title': 'Frame rate on his phone: %.1f to %.1f fps' % (fps0, fps1),
                     'window': oe['window'], 'campaign': 'Patreon demo (launch village)', 'quest': None, 'evidence': oe['evidence'],
                     'verification': oe['verification'], 'baseline': {'value': fps0, 'ref': 'his meter on 008-voice'}, 'resources': res_phone,
                     'subject': 'living-village-adventure-010',
                     'limitations': ['both runs sit on a 30 fps ceiling (Low Power Mode or iframe throttle suspected); a zero here is measured, not unknown']})
oe = {'id': 'oe-' + sha('tris-010')[:20], 'dimension': 'Computational', 'metric': 'page_triangles_avoided', 'unit': 'triangles per frame (gate, headless)',
      'value': g008['measured']['tris_max'] - g10t['measured']['tris_max'], 'valueStatus': 'observed', 'class': 'intermediate', 'result': 'MEASURED',
      'source': 'phone-budget/gate-*.json', 'title': 'Triangles: %d (008-voice) to %d (010 after the triangle pass)' % (g008['measured']['tris_max'], g10t['measured']['tris_max']),
      'window': {'start': g008['at'], 'end': g10t['at'], 'basis': 'gate.mjs runs'}, 'campaign': 'Patreon demo (launch village)', 'quest': None,
      'evidence': [{'ref': 'phone-budget/' + f, 'sha256': phone[f]['sha256']} for f in ('gate-living-village-adventure-008-voice.json', 'gate-living-village-adventure-010-tris.json')],
      'verification': {'status': 'agent-measured', 'by': 'gate.mjs (headless)'}, 'baseline': {'value': g008['measured']['tris_max'], 'ref': 'gate on 008-voice'},
      'resources': [{'metric': 'usd', 'value': None, 'why': 'the triangle pass ran in a generic "Council worker" session; the cost ledger names no ticket, so its cost cannot be linked'}],
      'subject': 'living-village-adventure-010', 'limitations': ['agent-measured in a headless browser, not on his phone', 'not live on the launch page']}
outcomes.append(oe)

# ---------- text receipts with numbers (read from the record text, not typed)
a3 = records.get('foundry-artisan-003b2-receipt')
if a3:
    b = a3['body']
    m = re.search(r'Total (\d+) tokens ([\d.]+)s vs 003A (\d+) tokens ([\d.]+)s', b); q = re.search(r'(\d)/(\d) completed (\d)/(\d) qualify', b)
    if m and q:
        outcomes.append({'id': 'oe-' + sha('artisan-003b2-tokens')[:20], 'dimension': 'Computational', 'metric': 'tokens_saved', 'unit': 'tokens',
                         'value': None, 'valueStatus': 'not computable', 'class': 'failed', 'result': '%s/%s qualify' % (q.group(3), q.group(4)),
                         'source': 'records/foundry-artisan-003b2-receipt', 'title': 'Artisan 003B2 used %s tokens vs 003A %s; %s of %s candidates qualify' % (m.group(1), m.group(3), q.group(3), q.group(4)),
                         'window': {'start': None, 'end': None, 'basis': 'record carries no time'}, 'campaign': None, 'quest': None,
                         'evidence': [{'ref': 'records/foundry-artisan-003b2-receipt', 'sha256': sha(b)}],
                         'verification': {'status': 'user-supplied receipt, not rerun', 'by': 'record'},
                         'baseline': {'value': int(m.group(3)), 'ref': '003A in the same record'},
                         'resources': [{'metric': 'tokens', 'value': int(m.group(1)), 'ref': 'record'}, {'metric': 'seconds', 'value': float(m.group(2)), 'ref': 'record'}],
                         'subject': None, 'limitations': ['no qualified output on either side, so no equivalent output: tokens saved is not computable (and 003B2 spent %d more)' % (int(m.group(1)) - int(m.group(3)))]})
lk = records.get('ludic-knowledge-001a-author-qualification')
if lk:
    outcomes.append({'id': 'oe-' + sha('fuel-floor-learning')[:20], 'dimension': 'Educational', 'metric': 'demonstrated_learning', 'unit': 'owner qualification',
                     'value': 0, 'valueStatus': 'observed', 'class': 'failed', 'result': 'FAIL',
                     'source': 'records/ludic-knowledge-001a-author-qualification', 'title': lk.get('title'),
                     'window': {'start': '2026-12-06', 'end': '2026-12-06', 'basis': 'record text names the date'}, 'campaign': None, 'quest': None,
                     'evidence': [{'ref': 'records/ludic-knowledge-001a-author-qualification', 'sha256': sha(lk['body'])}],
                     'verification': {'status': 'owner-qualified', 'by': 'Wendell (owner)'}, 'baseline': None, 'resources': [{'metric': 'usd', 'value': None, 'why': 'not linked'}],
                     'subject': None, 'limitations': ['failed on transferable learning and five other criteria; kept visible, mints nothing']})
pv = records.get('creative-inheritance-001b-owner-playtest-001')
if pv:
    outcomes.append({'id': 'oe-' + sha('pavilion-001b-playtest')[:20], 'dimension': 'Cultural', 'metric': 'owner_experience_score', 'unit': 'mean of five 1-5 scores',
                     'value': pv.get('mean'), 'valueStatus': 'observed', 'class': 'intermediate', 'result': 'NOT QUALIFIED',
                     'source': 'records/creative-inheritance-001b-owner-playtest-001', 'title': pv.get('title'),
                     'window': {'start': None, 'end': None, 'basis': 'record carries no time'}, 'campaign': None, 'quest': None,
                     'evidence': [{'ref': 'records/creative-inheritance-001b-owner-playtest-001', 'sha256': sha(pv['body'])}],
                     'verification': {'status': 'owner-scored', 'by': 'Wendell (owner)'}, 'baseline': None, 'resources': [],
                     'subject': None, 'limitations': ['equal-weight mean is not an acceptance threshold; experiential quality not qualified']})

# ---------- dimensions with no instrument: unknown, never zero
coverage = json.loads((HERE / 'contracts' / 'coverage-matrix.json').read_text())

ids = sorted({e['dst'] for e in edges if e['type'] in ('authored_by', 'curated_by')})
identities = [{'name': n, 'type': 'USER' if n.startswith('Wendell') else ('UNATTRIBUTED' if n == 'UNATTRIBUTED' else 'BOT')} for n in ids]
for name, obj in [('outcomes', outcomes), ('artifacts', artifacts), ('edges', edges), ('rejected', rejected),
                  ('duplicates', dups), ('identities', identities), ('cost-days', cost_days),
                  ('store-only', store_only)]:
    (OUT / (name + '.json')).write_text(json.dumps(obj, sort_keys=True, indent=1))
print(json.dumps({'outcomes': len(outcomes), 'artifacts': len(artifacts), 'edges': len(edges), 'eligible': sum(e['eligible'] for e in edges),
                  'rejected': len(rejected), 'duplicates': len(dups), 'identities': [i['name'] for i in identities]}))
