/**
 * BAR Query Foundry 001 proof, repeatable on the local database (never production):
 *   scripts/local/dev.sh run -- npx tsx scripts/bar-query/prove-bar-query-foundry.ts
 * Seeds a tagged fixture (ids start `bqf001-`), asserts the Dec 3–9 Pacific window, exact counts, pagination, access
 * isolation and legacy compatibility, writes a JSON receipt to stdout, and deletes its fixture.
 */
import { PrismaClient } from '@prisma/client'
import assert from 'node:assert/strict'
import { callBarQueryTool, resolveRange, type Deps, type Viewer } from '../../src/lib/mcp/bar-query'

const url = process.env.DATABASE_URL ?? ''
if (!/(localhost|127\.0\.0\.1)/.test(url)) throw new Error('refusing to run against a non-local DATABASE_URL')
const db = new PrismaClient()
const deps = db as unknown as Deps
const P = 'bqf001-'
const A = `${P}player-a`; const B = `${P}player-b`

const at = (s: string) => new Date(s)
// Window: Dec 3 00:00 PST (08:00Z) up to Dec 10 00:00 PST (08:00Z, excluded).
const fixtures = [
  { id: `${P}n-before`, t: '2026-12-03T07:59:59Z', who: A, vis: 'public', type: 'bar', note: 'one second before the window' },
  { id: `${P}n-start`, t: '2026-12-03T08:00:00Z', who: A, vis: 'public', type: 'quest', campaignRef: 'bruised-banana' },
  { id: `${P}n-mid1`, t: '2026-12-05T12:00:00Z', who: A, vis: 'public', type: 'vibe' },
  { id: `${P}n-mid2`, t: '2026-12-05T12:00:00Z', who: B, vis: 'public', type: 'bar', parentId: `${P}n-start` }, // same instant as mid1: tie by id
  { id: `${P}n-priv-a`, t: '2026-12-06T09:00:00Z', who: A, vis: 'private', type: 'bar' },
  { id: `${P}n-priv-b`, t: '2026-12-06T10:00:00Z', who: B, vis: 'private', type: 'bar' },
  { id: `${P}n-last`, t: '2026-12-10T07:59:59Z', who: B, vis: 'public', type: 'quest' },
  { id: `${P}n-after`, t: '2026-12-10T08:00:00Z', who: B, vis: 'public', type: 'bar', note: 'exactly the exclusive end' },
]
const heads = [
  { doc: `${P}r-in1`, t: '2026-12-04T10:00:00Z', kind: 'research', status: 'candidate', body: 'Ticket `cmxbqf0000000000000000001` candidate BAR' },
  { doc: `${P}r-in2`, t: '2026-12-08T10:00:00Z', kind: 'bar', status: null, body: 'a native bar record with no ticket' },
  { doc: `${P}r-out`, t: '2026-12-11T10:00:00Z', kind: 'research', status: 'candidate', body: 'after the window' },
  { doc: `${P}r-notbar`, t: '2026-12-05T10:00:00Z', kind: 'callsheet', status: null, body: 'not a BAR kind' },
]

async function clean() {
  await db.customBar.deleteMany({ where: { id: { startsWith: P } } })
  await db.player.deleteMany({ where: { id: { startsWith: P } } })
  await db.invite.deleteMany({ where: { token: { startsWith: P } } })
  await db.$executeRawUnsafe(`DELETE FROM board_doc_heads WHERE doc_id LIKE '${P}%'`)
}

async function main() {
  await clean()
  for (const id of [A, B]) await db.player.create({ data: { id, name: id, contactType: 'email', contactValue: `${id}@example.test`, invite: { create: { token: `${P}inv-${id}`, status: 'used' } } } as never })
  for (const f of fixtures) {
    await db.customBar.create({ data: {
      id: f.id, creatorId: f.who, title: `Title ${f.id}`, description: `Body ${f.id} `.repeat(f.id.endsWith('mid1') ? 60 : 1), type: f.type,
      visibility: f.vis, createdAt: at(f.t), campaignRef: (f as { campaignRef?: string }).campaignRef ?? null,
      parentId: (f as { parentId?: string }).parentId ?? null,
    } })
  }
  for (const h of heads) {
    await db.$executeRawUnsafe(
      `INSERT INTO board_doc_heads (board, collection, doc_id, save_id, title, path, kind, status, body_head, received_at)
       VALUES ('council','records',$1,$2,$3,$4,$5,$6,$7,$8::timestamp)`,
      h.doc, `save-${h.doc}`, `Title ${h.doc}`, `council/research/${h.doc}.md`, h.kind, h.status, h.body, h.t.replace('Z', ''))
  }

  const agent: Viewer = { kind: 'agent' }
  const win = { fromDate: '2026-12-03', toDate: '2026-12-09', timeZone: 'America/Los_Angeles' }
  const run = async (name: string, args: Record<string, unknown>, v: Viewer = agent) => {
    const r = await callBarQueryTool(name, args, v, deps)
    return r
  }
  const val = (r: Awaited<ReturnType<typeof run>>) => { assert.ok(r.ok, r.ok ? '' : r.error); return (r as { value: any }).value }
  const mine = (items: any[]) => items.filter((i) => String(i.id).includes(P) || String(i.title ?? '').includes(P))

  // 0. The window itself.
  const range = resolveRange(win)
  assert.equal(range.from!.toISOString(), '2026-12-03T08:00:00.000Z')
  assert.equal(range.to!.toISOString(), '2026-12-10T08:00:00.000Z')

  // 1. Exact counts for the Dec 3–9 Pacific window, public native only (agent default): start, mid1, mid2, last = 4.
  const all = val(await run('list_bars', { ...win, source: 'native', limit: 100 }))
  const nativeIn = mine(all.items)
  assert.deepEqual(nativeIn.map((i: any) => i.id).sort(), ['n-last', 'n-mid1', 'n-mid2', 'n-start'].map((x) => `bar:native:${P}${x}`).sort())
  assert.equal(all.counts.native.total >= 4, true)
  assert.equal(all.privateNativeHidden >= 2, true)

  // Scope the exact count assertions to the fixture by a query word that only fixtures carry.
  const scoped = { ...win, query: 'bqf001', limit: 2 }
  const s1 = val(await run('search_bars', { ...scoped, source: 'native' }))
  assert.equal(s1.counts.native.total, 4, 'exact native count in window')
  assert.deepEqual(s1.counts.native.byType, { bar: 1, quest: 2, vibe: 1 })
  assert.equal(s1.counts.native.linkage.withCampaignRef, 1)
  assert.equal(s1.counts.native.linkage.withParentOrRoot, 1)
  assert.equal(s1.counts.native.linkage.withNoCampaignOrParentPointer, 2)
  assert.equal(s1.privateNativeHidden, 2)

  // 2. Pagination: pages of 2 walk all 4 with no repeat and no gap, in one stable order, counts unchanged by the cursor.
  const seen: string[] = []
  let cursor: string | null = null; let pages = 0
  do {
    const p = val(await run('search_bars', { ...scoped, source: 'native', cursor: cursor ?? undefined }))
    assert.equal(p.counts.native.total, 4)
    seen.push(...p.items.map((i: any) => i.id)); cursor = p.pagination.nextCursor; pages++
  } while (cursor)
  assert.equal(pages, 2); assert.equal(new Set(seen).size, 4); assert.equal(seen.length, 4)
  assert.equal(seen[0], `bar:native:${P}n-last`, 'newest first')
  assert.deepEqual(seen.slice(1, 3), [`bar:native:${P}n-mid2`, `bar:native:${P}n-mid1`], 'same-instant tie broken by id, descending')

  // 3. Research candidates, labelled apart; the callsheet kind is not a BAR; out-of-window excluded.
  const r = val(await run('search_bars', { ...scoped, source: 'research_candidate', limit: 100 }))
  assert.equal(r.counts.researchCandidates.total, 2)
  assert.equal(r.counts.researchCandidates.withTicketText, 1)
  assert.ok(r.items.every((i: any) => i.source === 'research_candidate' && i.isNativeBar === false))
  const ticketItem = r.items.find((i: any) => i.id.endsWith('r-in1'))
  assert.deepEqual(ticketItem.linkage.ticketRefs.values, ['cmxbqf0000000000000000001'])
  assert.equal(ticketItem.linkage.ticketRefs.authoritative, false)
  assert.ok(ticketItem.linkage.gaps.includes('no_structured_campaign_link'))
  assert.equal(ticketItem.qualification.state, 'candidate')
  assert.equal(ticketItem.createdAt, null); assert.match(ticketItem.createdAtSource, /^absent/); assert.equal(ticketItem.updatedAt, '2026-12-04T10:00:00.000Z')
  assert.equal(r.items.find((i: any) => i.id.endsWith('r-in2')).qualification.state, 'not_recorded')

  // 4. Merged stream: both sources, one order, cursor carries both marks; 6 in all, walked 4 at a time.
  const m1 = val(await run('search_bars', { ...win, query: 'bqf001', limit: 4 }))
  assert.equal(m1.counts.total, 6); assert.equal(m1.pagination.hasMore, true)
  const m2 = val(await run('search_bars', { ...win, query: 'bqf001', limit: 4, cursor: m1.pagination.nextCursor }))
  const ids = [...m1.items, ...m2.items].map((i: any) => i.id)
  assert.equal(new Set(ids).size, 6); assert.equal(m2.pagination.hasMore, false)
  const times = [...m1.items, ...m2.items].map((i: any) => i.windowAt)
  assert.deepEqual(times, [...times].sort().reverse(), 'one global newest-first order across both sources')

  // 5. No invented timestamps.
  const one = val(await run('get_bar', { id: `bar:native:${P}n-start` }))
  assert.equal(one.updatedAt, null); assert.match(one.updatedAtSource, /^absent/)
  assert.equal(one.createdAt, '2026-12-03T08:00:00.000Z')
  assert.equal(one.linkage.campaign.campaignRef, 'bruised-banana')
  const legacy = val(await run('get_bar', { id: `bar:native:${P}n-mid1` })) // no campaign, no parent: a legacy-shaped BAR
  assert.deepEqual(legacy.linkage.gaps, ['no_campaign_pointer']); assert.equal(legacy.description.length > 280, true, 'get_bar returns the whole text')
  const listed = val(await run('search_bars', { ...win, query: 'bqf001', source: 'native', limit: 100 })).items.find((i: any) => i.id.endsWith('n-mid1'))
  assert.equal(listed.descriptionTruncated, true)
  assert.equal(listed.description.length <= 281, true)
  // Bare cuid (legacy callers) resolves as native.
  assert.equal(val(await run('get_bar', { id: `${P}n-start` })).id, `bar:native:${P}n-start`)

  // 6. Access isolation. Player A sees public + their own private, never B's private; B likewise; neither reads candidates.
  const va: Viewer = { kind: 'player', playerId: A }; const vb: Viewer = { kind: 'player', playerId: B }
  const pa = val(await run('search_bars', { ...win, query: 'bqf001' }, va))
  assert.deepEqual(pa.items.map((i: any) => i.id).sort(), [...['n-last', 'n-mid1', 'n-mid2', 'n-priv-a', 'n-start']].map((x) => `bar:native:${P}${x}`).sort())
  assert.equal(pa.counts.native.total, 5); assert.equal(pa.privateNativeHidden, null, 'a player is never told how many BARs are hidden')
  assert.equal(pa.items.find((i: any) => i.id.endsWith('n-mid2')).owner.creatorId, null, "another player's id is not shown")
  const pb = val(await run('search_bars', { ...win, query: 'bqf001' }, vb))
  assert.equal(pb.items.some((i: any) => i.id.endsWith('n-priv-a')), false); assert.equal(pb.items.some((i: any) => i.id.endsWith('n-priv-b')), true)
  assert.equal((await run('get_bar', { id: `bar:native:${P}n-priv-b` }, va)).ok, false, "A cannot read B's private BAR by id")
  assert.equal((await run('get_bar', { id: `bar:native:${P}n-priv-b` }, agent)).ok, false, 'the council key needs includePrivate for a private BAR')
  assert.equal((await run('get_bar', { id: `bar:native:${P}n-priv-b`, includePrivate: true }, agent)).ok, true)
  assert.equal((await run('list_bars', { ...win, source: 'research_candidate' }, va)).ok, false)
  assert.equal((await run('get_bar', { id: `bar:research:${P}r-in1` }, va)).ok, false)
  assert.equal((await run('list_bars', { ...win, includePrivate: true }, va)).ok, false)
  const withPrivate = val(await run('search_bars', { ...win, query: 'bqf001', source: 'native', includePrivate: true }))
  assert.equal(withPrivate.counts.native.total, 6)

  // 7. Refusals: a zone-less instant is a guess; a bad cursor; an empty window.
  assert.equal((await run('list_bars', { from: '2026-12-03T00:00:00' })).ok, false)
  assert.equal((await run('list_bars', { cursor: 'nope' })).ok, false)
  assert.equal((await run('list_bars', { from: '2026-12-10T00:00:00Z', to: '2026-12-03T00:00:00Z' })).ok, false)

  // Receipt: the live shape of the store, for the implementation receipt (counts of everything, not fixtures).
  const live = val(await run('list_bars', { ...win, limit: 1 }))
  console.log(JSON.stringify({ proof: 'pass', assertions: 'see source', window: live.window, liveLocalCounts: live.counts }, null, 2))
}

main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(async () => { await clean().catch(() => {}); await db.$disconnect() })
