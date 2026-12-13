import { describe, expect, it } from 'vitest'
import { conceptGate, conceptOf, needsImage, releaseDependents, splitForConcept } from '../concept-art'
import { evidenceGaps } from '../chatgpt-lane'
import { pushTicket, steerTicket, rehomeImageNeeds, unholdTicket } from '../queue'

type Row = Record<string, any>
const NOW = new Date('2026-12-12T18:00:00Z')

function fakeDb(seed: Row[] = []) {
  const tickets: Row[] = [...seed]
  const db: any = {
    workLane: { findMany: async () => [], findUnique: async () => null },
    boardEdge: { upsert: async () => ({}), findMany: async () => [], updateMany: async () => ({}) },
    workTicket: {
      findUnique: async ({ where }: Row) => tickets.find(t => (where.id ? t.id === where.id : t.sourceKey === where.sourceKey)) ?? null,
      findUniqueOrThrow: async ({ where }: Row) => tickets.find(t => t.id === where.id)!,
      findMany: async ({ where }: Row) => tickets.filter(t => (!where?.lane || t.lane === where.lane) && (!where?.state || t.state === where.state)),
      create: async ({ data }: Row) => { const t = { id: 'n' + (tickets.length + 1), state: 'ready', attempts: 0, claimedBy: null, leaseUntil: null, result: null, ...data }; tickets.push(t); return t },
      update: async ({ where, data }: Row) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t },
      count: async ({ where }: Row) => tickets.filter(t => where.id.in.includes(t.id) && t.state !== 'done').length,
      groupBy: async () => [],
    },
  }
  return { db, tickets }
}

const held = (over: Row = {}): Row => ({ id: 'b1', sourceKey: 'k1', title: 'Build the six village people', brief: 'Remake them in Tripo.',
  basis: { rows: [] }, lane: 'claude', lanes: ['claude'], state: 'held', attempts: 0, result: null, ...over })

describe('needsImage reads the tag first, then the title', () => {
  it('flags titles that name a drawing as the work', () => {
    for (const t of ['Concept: Lake sect vibe frames and views (ChatGPT)', 'Draw Living Commons concept art from the ten frozen-village stills',
      'Draw the founder for the Art Bible', 'Six village concept sheets', 'Heaven key art, wide', 'Master Yun character sheet'])
      expect(needsImage(t, ''), t).toBe(true)
  })
  it('leaves builds that follow a concept alone', () => {
    for (const t of ['Build the Mountain Passage village to the approved concept', 'Match the white bloom and phone red spike to the red-flower concept',
      "Bring back ChatGPT's farm tool, weed and woodlot concept sheets as a look", 'Build the grove at X -11 (after concept art)', 'Retime the dao page'])
      expect(needsImage(t, ''), t).toBe(false)
  })
  it('lets the tag say yes or no whatever the words', () => {
    expect(needsImage('Retime the dao page', '', { needs: ['image'] })).toBe(true)
    expect(needsImage('Concept: sheets', '', { needs: [] })).toBe(false)
  })
  it('never flags the build half of a split', () => {
    expect(needsImage('Concept art: x', '', { conceptRequired: true })).toBe(false)
  })
})

describe('the build waits on pictures', () => {
  it('gate refuses a build with no pictures and lets one with pictures through', () => {
    expect(conceptGate({ rows: [] })).toBeNull()
    expect(conceptGate({ conceptRequired: true, blockedOn: ['c1'] })).toMatch(/waits on concept art/)
    expect(conceptGate({ conceptRequired: true, blockedOn: ['c1'], concept: { ticket: 'c1', pictures: [] } })).not.toBeNull()
    expect(conceptGate({ conceptRequired: true, blockedOn: ['c1'], concept: { ticket: 'c1', pictures: ['a'.repeat(64)] } })).toBeNull()
  })
  it('a concept completion needs picture ids, not a commit', () => {
    expect(evidenceGaps({ summary: 'drew six sheets' }, true)).toHaveLength(1)
    expect(evidenceGaps({ summary: 'x', pictures: ['not an id'] }, true)[0]).toMatch(/ids/)
    expect(evidenceGaps({ summary: 'x', pictures: ['b'.repeat(64), 'foundry-image-abc123'] }, true)).toEqual([])
    expect(evidenceGaps({ summary: 'x', pictures: ['b'.repeat(64)] }, false)).toContain('revision (7 to 40 hex characters)')
  })
})

describe('split, release, unhold', () => {
  it('splits into a concept ticket in chatgpt and a held build, once', async () => {
    const { db, tickets } = fakeDb([held()])
    const r = await splitForConcept(db, 'b1', { by: 't', now: NOW })
    expect(r).toMatchObject({ ok: true, already: false, split: { concept: { lane: 'chatgpt' }, build: { id: 'b1', state: 'held' } } })
    const concept = tickets.find(t => t.sourceKey === 'concept/b1')!
    expect(concept.basis).toMatchObject({ needs: ['image'], unblocks: ['b1'] })
    expect(concept.brief).toMatch(/Pull references first/)
    expect(conceptOf(tickets[0].basis)).toMatchObject({ required: true, blockedOn: [concept.id] })
    expect(await splitForConcept(db, 'b1', { by: 't', now: NOW })).toMatchObject({ ok: true, already: true })
    expect(tickets).toHaveLength(2)
  })
  it('refuses to unhold the build until the concept has pictures, then lifts it', async () => {
    const { db, tickets } = fakeDb([held()])
    await splitForConcept(db, 'b1', { by: 't', now: NOW })
    expect(await unholdTicket(db, 'b1')).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/waits on concept art/) })
    const concept = tickets.find(t => t.sourceKey === 'concept/b1')!
    const out = await releaseDependents(db, concept.id, ['c'.repeat(64)], 'six sheets', NOW)
    expect(out).toEqual([{ id: 'b1', released: false }]) // gate 'look': his approval is the unhold
    expect(tickets[0].result).toMatch(/waiting on his approval/)
    expect(await unholdTicket(db, 'b1')).toMatchObject({ ok: true })
  })
  it('a build split with gate auto is readied by the pictures themselves', async () => {
    const { db, tickets } = fakeDb([held()])
    await splitForConcept(db, 'b1', { by: 't', now: NOW, gate: 'auto' })
    const concept = tickets.find(t => t.sourceKey === 'concept/b1')!
    expect(await releaseDependents(db, concept.id, ['c'.repeat(64)], undefined, NOW)).toEqual([{ id: 'b1', released: true }])
    expect(tickets[0]).toMatchObject({ state: 'ready', lane: 'claude' })
  })
})

describe('routing', () => {
  it('a concept ticket posted to claude lands in chatgpt, with the move on its basis', async () => {
    const { db } = fakeDb()
    const r = await pushTicket(db, { sourceKey: 's1', title: 'Concept: Fire sect vibe frames', brief: 'draw', lanes: ['claude'], explicitLanes: true,
      basis: { rows: [], answer: '', label: '', steer: '', savedAt: '' } })
    expect(r.ticket).toMatchObject({ lane: 'chatgpt', state: 'ready', lanes: ['chatgpt'] })
    expect((r.ticket.basis as any).needs).toEqual(['image'])
    expect((r.ticket.basis as any).routedToImageLane.from).toEqual(['claude'])
  })
  it('an ordinary build still goes to claude', async () => {
    const { db } = fakeDb()
    const r = await pushTicket(db, { sourceKey: 's2', title: 'Retime the dao page', brief: 'x', lanes: ['claude'],
      basis: { rows: [], answer: '', label: '', steer: '', savedAt: '' } })
    expect(r.ticket.lane).toBe('claude')
  })
  it('the claim sweep moves a ready concept ticket out of claude; a build stays', async () => {
    const { db, tickets } = fakeDb([held({ id: 'c9', title: 'Draw the founder for the Art Bible', state: 'ready' }), held({ id: 'b9', title: 'Retime the dao page', state: 'ready' })])
    expect(await rehomeImageNeeds(db, 'claude')).toBe(1)
    expect(tickets[0]).toMatchObject({ lane: 'chatgpt', lanes: ['chatgpt'] })
    expect(tickets[1].lane).toBe('claude')
    expect(await rehomeImageNeeds(db, 'chatgpt')).toBe(0)
  })
  it('steer: a drawing cannot be steered to claude; chatgpt takes it alone; split makes the pair', async () => {
    const { db, tickets } = fakeDb([held({ id: 'c1', title: 'Concept: Wind sect vibe frames', lane: 'deepai', lanes: ['deepai'] })])
    expect(await steerTicket(db, 'c1', 'claude', 'm', NOW)).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/image model/) })
    expect(await steerTicket(db, 'c1', 'chatgpt', 'm', NOW)).toMatchObject({ ok: true })
    expect(tickets[0]).toMatchObject({ lane: 'chatgpt', lanes: ['chatgpt'], state: 'ready' })
    const b = fakeDb([held()])
    expect(await steerTicket(b.db, 'b1', 'split', 'm', NOW)).toMatchObject({ ok: true, split: { concept: { lane: 'chatgpt' } } })
  })
})

import { AUDIO_LANES, isAudioLane, needsAudio } from '../concept-art'
describe('audio is routed the same way, to the claude lane (Higgsfield)', () => {
  it('reads titles that make sound, not builds that play it', () => {
    expect(needsAudio('Make sect teaser music and voiceover')).toBe(true)
    expect(needsAudio('Wire the teaser music into the village')).toBe(false)
    expect(needsAudio('Retime the dao page')).toBe(false)
    expect(needsAudio('x', { needs: ['audio'] })).toBe(true)
  })
  it('names the claude lane as the audio lane', () => {
    expect(AUDIO_LANES).toEqual(['claude'])
    expect(isAudioLane('claude')).toBe(true)
    expect(isAudioLane('chatgpt')).toBe(false)
  })
  it('places a ticket that needs audio in the audio lane, ready, whatever lane the poster named', async () => {
    const { db } = fakeDb()
    const r = await pushTicket(db, { sourceKey: 'a1', title: 'Make sect teaser music and voiceover', brief: 'x', lanes: ['freebuff'],
      basis: { rows: [], answer: '', label: '', steer: '', savedAt: '' } })
    expect(r.ticket.lanes).toEqual(['claude'])
    expect(r.ticket.state).not.toBe('held')
    expect((r.ticket.basis as any).needs).toEqual(['audio'])
  })
})
