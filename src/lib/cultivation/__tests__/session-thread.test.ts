/**
 * Cultivation Cardcraft 002 (records cultivation-session-quest-thread-001, cultivation-to-campaign-bridge-001):
 * sessions end without finishing anything else, drafts are kept or let go only on the player's say, the thread is
 * owner-only and in order, v2 saves upgrade without loss, and quest drafts keep the QuestProposal row's shape.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import * as C0 from '../../../../public/foundry/cultivation/core.js'
import moveTable from '../../quest-grammar/move-table.json'
const C: any = C0

const ME = 'fixture-player'
let n = 0
const k = () => `st${++n}`
function play() {
  let s = C.newStore({ ownerId: ME, moveTable })
  const ok = (r: any) => { expect(r.ok, r.why).toBe(true); s = r.store; return r }
  const id = ok(C.createCreation(s, ME, { title: 'A supper where the street meets' }, k())).id
  ok(C.answer(s, ME, id, 'q2', ['wood:delighted'], k()))
  ok(C.answer(s, ME, id, 'q4', ['water:isolated', 'metal:anxiety'], k()))
  const r1 = ok(C.startRound(s, ME, id, 'water_wood', 'exp:renew-vitality', k())).roundId
  ok(C.report(s, ME, id, r1, { observation: 'Lighter', satisfied: ['wood:delighted'], outcome: 'shift_confirmed' }, k()))
  ok(C.saveBar(s, ME, id, r1, { confirm: true }, k()))
  const r2 = ok(C.startRound(s, ME, id, 'metal_wood', null, k())).roundId
  ok(C.report(s, ME, id, r2, { observation: '', outcome: 'declined' }, k()))
  return { get s() { return s }, set s(x) { s = x }, id, ok }
}

describe('Done for now', () => {
  it('ends the session and nothing else: open creation, no extra mint, no certificate', () => {
    const p = play()
    const mints = p.s.mints.length
    const r = p.ok(C.endSession(p.s, ME, p.id, { synthesis: 'It adds up', next: 'Ask Dana', at: 'today' }, k()))
    expect(r.ended).toBe(true)
    const c = p.s.creations[p.id]
    expect(c.status).toBe('open')
    expect(p.s.mints.length).toBe(mints)
    expect(p.s.certs.length).toBe(0)
    expect(c.sessions[0].events.map((e: any) => e.kind)).toEqual(['planted', 'answered', 'answered', 'round', 'reported', 'bar', 'round', 'reported'])
  })
  it('is idempotent: a second Done with nothing new ends nothing and counts nothing', () => {
    const p = play()
    p.ok(C.endSession(p.s, ME, p.id, {}, k()))
    const r = p.ok(C.endSession(p.s, ME, p.id, {}, k()))
    expect(r.ended).toBe(false)
    expect(p.s.creations[p.id].sessions.length).toBe(1)
    const key = k()
    const a = p.ok(C.endSession(p.s, ME, p.id, {}, key)); const b = C.endSession(p.s, ME, p.id, {}, key)
    expect(b.duplicate).toBe(true); expect(a.ok).toBe(true)
  })
  it('asks keep or let go for an open practice, never chooses for the player, never touches a kept BAR', () => {
    const p = play()
    const r3 = p.ok(C.startRound(p.s, ME, p.id, 'water_wood', null, k())).roundId
    expect(C.endSession(p.s, ME, p.id, {}, k()).why).toMatch(/Keep the unfinished words/)
    const keep = C.endSession(p.s, ME, p.id, { drafts: 'keep', draft: { report: { text: 'half' } } }, k())
    expect(keep.ok).toBe(true)
    expect(keep.store.creations[p.id].pendingDraft.report.text).toBe('half')
    const t = C.takeDraft(keep.store, ME, p.id, k())
    expect(t.draft.report.text).toBe('half'); expect(t.store.creations[p.id].pendingDraft).toBe(null)
    const drop = p.ok(C.endSession(p.s, ME, p.id, { drafts: 'discard' }, k()))
    const c = drop.store.creations[p.id]
    expect(c.rounds.find((r: any) => r.id === r3).status).toBe('set_aside')
    expect(Object.keys(drop.store.bars).length).toBe(1)
  })
  it('a child is its own creation; the parent records it and stays open', () => {
    const p = play()
    const child = p.ok(C.createCreation(p.s, ME, { title: 'Ask Dana to co-host', parentId: p.id }, k())).id
    p.ok(C.endSession(p.s, ME, child, {}, k()))
    expect(p.s.creations[p.id].sessions[0].events.some((e: any) => e.kind === 'child' && e.creationId === child)).toBe(true)
    expect(C.threadFor(p.s, ME, p.id).children.map((x: any) => x.id)).toEqual([child])
  })
})

describe('the thread', () => {
  it('is for the owner only, and the public view carries no words', () => {
    const p = play()
    p.ok(C.endSession(p.s, ME, p.id, { synthesis: 'secret synthesis', next: 'secret step' }, k()))
    expect(C.threadFor(p.s, 'someone-else', p.id)).toBe(null)
    expect(C.sessionSummary(p.s, 'someone-else', p.id)).toBe(null)
    const t = C.threadFor(p.s, ME, p.id)
    expect(t.label).toBe('Unassigned creation thread'); expect(t.quest).toBe(null)
    expect(t.next).toBe('secret step')
    const pub = JSON.stringify(C.publicView(p.s))
    for (const w of ['secret', 'Lighter', 'A supper']) expect(pub).not.toContain(w)
  })
  it('upgrades a v2 save without losing a round or BAR, and invents no session for old rounds', () => {
    const p = play()
    const v2 = JSON.parse(JSON.stringify(p.s)); v2.v = 2
    for (const c of Object.values<any>(v2.creations)) { delete c.sessions; delete c.pendingDraft }
    delete v2.quests; delete v2.campaigns
    const up = C.load(JSON.stringify(v2), ME)
    expect(up.v).toBe(3); expect(up.migratedFrom.v).toBe(2)
    expect(Object.keys(up.bars)).toEqual(Object.keys(p.s.bars))
    const t = C.threadFor(up, ME, p.id)
    expect(t.sessions).toEqual([]); expect(t.earlier.length).toBe(2)
    expect(() => C.load(JSON.stringify(v2), 'someone-else')).toThrow()
  })
})

describe('quest drafts (gate 2)', () => {
  it('needs an explicit yes, a goal, a visible criterion, a move and a kept BAR', () => {
    const p = play()
    const bar = Object.keys(p.s.bars)[0]
    const base = { confirm: true, goal: 'Host the supper', criterion: 'Six neighbours eat together', moveType: 'showUp', sourceKind: 'aligned_action', sourceBarIds: [bar] }
    expect(C.draftQuest(p.s, ME, p.id, { ...base, confirm: false }, k()).ok).toBe(false)
    expect(C.draftQuest(p.s, ME, p.id, { ...base, criterion: '' }, k()).ok).toBe(false)
    expect(C.draftQuest(p.s, ME, p.id, { ...base, moveType: 'levelUp' }, k()).ok).toBe(false)
    expect(C.draftQuest(p.s, ME, p.id, { ...base, sourceBarIds: [] }, k()).ok).toBe(false)
    expect(C.draftQuest(p.s, ME, p.id, { ...base, sourceBarIds: ['bar-not-mine'] }, k()).ok).toBe(false)
    expect(C.draftQuest(p.s, 'someone-else', p.id, base, k()).ok).toBe(false)
  })
  it('two related drafts share one local campaign; no BAR, mint, campaign or completion is added', () => {
    const p = play()
    const bar = Object.keys(p.s.bars)[0]; const bars = Object.keys(p.s.bars).length; const mints = p.s.mints.length
    const a = p.ok(C.draftQuest(p.s, ME, p.id, { confirm: true, goal: 'Host the supper', criterion: 'Six neighbours eat together', moveType: 'showUp', sourceKind: 'aligned_action', sourceBarIds: [bar] }, k()))
    expect(a.local).toBe(true); expect(a.campaignRef).toBe(`local-draft:${p.id}`)
    const child = p.ok(C.createCreation(p.s, ME, { title: 'Learn the names', parentId: p.id }, k())).id
    const b = p.ok(C.draftQuest(p.s, ME, child, { confirm: true, goal: 'Learn the names on my block', criterion: 'I greet ten neighbours by name', moveType: 'openUp', sourceKind: 'learning', sourceBarIds: [bar], relatesTo: a.questId }, k()))
    expect(b.campaignRef).toBe(a.campaignRef)
    expect(Object.keys(p.s.campaigns)).toEqual([a.campaignRef])
    expect(p.s.campaigns[a.campaignRef].questIds).toEqual([a.questId, b.questId])
    expect(Object.keys(p.s.bars).length).toBe(bars); expect(p.s.mints.length).toBe(mints)
    for (const q of Object.values<any>(p.s.quests)) { expect(q.status).toBe('draft'); expect(q.reviewStatus).toBe('local_draft') }
    expect(C.draftQuest(p.s, ME, p.id, { confirm: true, goal: 'host the supper', criterion: 'x y z', moveType: 'showUp', sourceKind: 'opening', sourceBarIds: [bar] }, k()).why).toMatch(/already holds/)
  })
  it('a campaign the surface passes in is used by its ref; none is made up', () => {
    const p = play()
    const bar = Object.keys(p.s.bars)[0]
    const r = p.ok(C.draftQuest(p.s, ME, p.id, { confirm: true, goal: 'Host the supper', criterion: 'Six neighbours eat together', moveType: 'showUp', sourceKind: 'aligned_action', sourceBarIds: [bar], campaign: { ref: 'bruised-banana', label: 'Bruised Banana' } }, k()))
    expect(r.local).toBe(false); expect(r.campaignRef).toBe('bruised-banana')
    expect(C.proposalRowOf(p.s, r.questId).campaignRef).toBe('bruised-banana')
  })
  it('the hand-off row uses only QuestProposal columns from prisma/schema.prisma, and a local draft sends no campaignRef', () => {
    const p = play()
    const bar = Object.keys(p.s.bars)[0]
    const q = p.ok(C.draftQuest(p.s, ME, p.id, { confirm: true, goal: 'Host the supper', criterion: 'Six neighbours eat together', moveType: 'showUp', sourceKind: 'aligned_action', sourceBarIds: [bar] }, k())).questId
    const row = C.proposalRowOf(p.s, q)
    const schema = fs.readFileSync(path.resolve(__dirname, '../../../../prisma/schema.prisma'), 'utf8')
    const model = schema.match(/model QuestProposal \{([\s\S]*?)\n\}/)![1]
    const cols = [...model.matchAll(/^\s+(\w+)\s+\w/gm)].map((m) => m[1])
    for (const key of Object.keys(row)) expect(cols, key).toContain(key)
    expect(row.campaignRef).toBe(null)
    expect(JSON.parse(row.completionConditions)).toEqual(['Six neighbours eat together'])
  })
})
