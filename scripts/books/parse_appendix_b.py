#!/usr/bin/env python3
"""Parse Mastering the Game of Allyship, Appendix B (Quests & Campaigns), into shaped quests. No model call.

usage: python3 scripts/books/parse_appendix_b.py <trade-edition text> [--out src/lib/book-quests/mtgoa-appendix-b.json]

The source is the text of the trade edition (MTGOA_2026-09-24_trade.pdf) that Wendell uploaded on 2026-11-18. Appendix B
already holds the shape the council asked for (pass book-quest-npcs-1, position bqp-book-shape): the shadow running,
the gift, three tasks, the capture. Every book field below is the book's own text, quoted unaltered; only the page
furniture (running heads and page numbers) and line breaks are removed.

Fields this script adds that are NOT the book's: `foregroundedQuadrants` (the ontology's field; Wendell ruled
2026-11-29 that the AQAL quadrant sorts personal from allyship quests) and `channel`. They are an agent's reading, kept
in QUADRANT_READING below with a reason each, and marked `reading: "agent"` in the output until he or a steward rules.
"""
import json, re, sys

args = sys.argv[1:]
src = args[0]
out = args[args.index('--out') + 1] if '--out' in args else 'src/lib/book-quests/mtgoa-appendix-b.json'

lines = open(src, encoding='utf-8').read().split('\n')
start = next(i for i, l in enumerate(lines) if l.strip() == 'Quests & Campaigns' and i > 11000)
end = next(i for i, l in enumerate(lines) if i > start and l.replace(' ', '').startswith('AppendixC'))
FURNITURE = re.compile(r'^(\d{3}|Quests & Campaigns \d{3}|\d{3} Mastering the Game of Allyship)$')
body = [l.rstrip() for l in lines[start:end] if not FURNITURE.match(l.strip())]
text = '\n'.join(body)


def flat(s):
    """Join the PDF's hard line breaks into one line; keep the book's words and punctuation."""
    return re.sub(r'\s*\n\s*', ' ', s.strip()).replace('\u0002 ', '').replace('\u0002', '').replace('  ', ' ')


# The agent's quadrant reading (unruled). First entry is the foregrounded one and picks the giver.
QUADRANT_READING = {
    'forest-walk': (['I'], 'naming which daemon runs in you is interior and individual'),
    'shaman-read': (['I'], 'reading the channel in yourself before you respond'),
    'challengers-question': (['I', 'We'], 'the pause is interior; task 2 asks one person a question'),
    'regents-inventory': (['It', 'Its'], 'listing inherited standing and setting a limit are exterior acts on a held position'),
    'architects-blueprint': (['It', 'Its'], 'naming the load-bearing assumption and building one condition'),
    'diplomats-bridge': (['We'], 'entering to learn and making real contact across a gap'),
    'sages-principle': (['We'], 'naming the game to people still in it, and staying'),
    'players-full-game': (['I', 'We', 'It', 'Its'], 'all four domains for thirty days; read back as who you become'),
    'gather-resources': (['We'], 'move a real resource to someone who needs it; a partner checks'),
    'skillful-organizing': (['Its'], 'the conditions that let other people act; a team container'),
    'direct-action': (['Its', 'It'], 'one clean intervention inside a situation; an accountability partner'),
    'raise-awareness': (['We', 'Its'], 'a story that moves awareness in someone; a community audience'),
}
CHANNEL = {'shaman-read': 'all five, named'}   # the book names a channel only in Quest 2


def slug(title):
    t = re.sub(r'^The ', '', title).replace('’s', 's').replace("'s", 's')
    return re.sub(r'[^a-z]+', '-', t.lower()).strip('-')


quests = []
qblocks = re.split(r'\n(?=Quest \d — )', text.split('The Four Campaigns')[0])[1:]
for qb in qblocks:
    head, rest = qb.split('\n', 1)
    n, title = re.match(r'Quest (\d) — (.+)', head).groups()
    meta_end = rest.index('The shadow running')
    meta = flat(rest[:meta_end]).split(' · ')
    chapter, daemon, domain, length = meta[0], meta[1].replace('Daemon: ', '').replace('Daemons: ', ''), meta[2].replace('Domain: ', ''), meta[3]
    shadow_m = re.search(r'The shadow running:\s*(.+?)\n(?=The gift)', rest, re.S)
    gift_m = re.search(r'The gift(?: is|:)\s*(.+?)\n(?=1\. )', rest, re.S)
    tasks = [flat(t) for t in re.findall(r'(?:^|\n)\d\.\s(.+?)(?=\n\d\.\s|\Z)', rest[gift_m.end() - 1:] if gift_m else rest, re.S)]
    gift_raw = gift_m.group(0)
    gift = flat(re.sub(r'^The gift(?: is|:)\s*', '', gift_raw.strip()))
    if gift_raw.startswith('The gift is'): gift = gift[0].upper() + gift[1:]
    sid = slug(title)
    quad, why = QUADRANT_READING[sid]
    quests.append({
        'id': sid, 'kind': 'quest', 'number': int(n), 'title': title,
        'chapter': chapter, 'daemons': daemon, 'domain': domain, 'length': length,
        'shadowRunning': flat(shadow_m.group(1)), 'gift': gift, 'tasks': tasks,
        'capture': tasks[-1] if len(tasks) == 3 else None,
        'foregroundedQuadrants': quad, 'quadrantReason': why, 'reading': 'agent',
        'channel': CHANNEL.get(sid),
    })

camp_text = text.split('The Four Campaigns', 1)[1]
cblocks = re.split(r'\n(?=(?:Gather Resources|Skillful Organizing|Direct Action|Raise Awareness) Campaign\n)', camp_text)[1:]
for cb in cblocks:
    head, rest = cb.split('\n', 1)
    meta_end = rest.index('What it builds')
    meta = flat(rest[:meta_end]).split(' · ')
    builds = flat(re.search(r'What it builds:\s*(.+?)\n(?=– Week 1)', rest, re.S).group(1))
    weeks = []
    for wm in re.finditer(r'– Week (\d) — (.+?)(?=\n– Week|\nRun it with)', rest, re.S):
        w = flat(wm.group(2))
        name, _, task = w.partition('. ')
        weeks.append({'week': int(wm.group(1)), 'name': name, 'task': task})
    run_with = flat(re.search(r'\n(Run it with .+?)(?=\n·|\Z)', rest, re.S).group(1))
    run_with = run_with.split(' · · ·')[0].strip()
    sid = slug(head.replace(' Campaign', ''))
    quad, why = QUADRANT_READING[sid]
    quests.append({
        'id': sid, 'kind': 'campaign', 'title': head,
        'domain': meta[0].replace('Domain: ', ''), 'daemons': meta[1].replace('Daemons: ', ''), 'length': meta[2],
        'company': meta[3], 'whatItBuilds': builds, 'weeks': weeks, 'runWith': run_with,
        'foregroundedQuadrants': quad, 'quadrantReason': why, 'reading': 'agent', 'channel': None,
    })

assert len([q for q in quests if q['kind'] == 'quest']) == 8, 'Appendix B has eight quests'
assert len([q for q in quests if q['kind'] == 'campaign']) == 4, 'Appendix B has four campaigns'
for q in quests:
    if q['kind'] == 'quest': assert len(q['tasks']) == 3, (q['id'], q['tasks'])
    else: assert len(q['weeks']) == 3, (q['id'], q['weeks'])
doc = {
    'book': 'Mastering the Game of Allyship',
    'source': 'Appendix B, Quests & Campaigns, trade edition MTGOA_2026-09-24_trade.pdf (uploaded 2026-11-18)',
    'parsedBy': 'scripts/books/parse_appendix_b.py (no model call)',
    'quadrantNote': 'foregroundedQuadrants and channel are an agent reading, not the book and not ruled by Wendell.',
    'quests': quests,
}
json.dump(doc, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
open(out, 'a').write('\n')
print(f'wrote {out}: {len(quests)} shaped quests')
