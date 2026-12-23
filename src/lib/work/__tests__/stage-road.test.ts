import { describe, expect, it, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
const store = vi.hoisted(() => ({ sheet: '' as string | null }))
vi.mock('@/lib/board/content-store', () => ({ readText: async () => store.sheet }))
const made = vi.hoisted(() => ({ rows: [] as { id: string; sourceKey: string; state: string; result: string | null; createdAt: Date; title: string; basis: unknown }[] }))
vi.mock('../queue', () => ({
  dryLanes: async () => new Set(), beatLane: async () => {}, returnLapsed: async () => 0, unholdTicket: async () => ({ ok: false }),
  pushTicket: async (_db: unknown, d: { sourceKey: string; title: string; basis: unknown }) => {
    const hit = made.rows.find(r => r.sourceKey === d.sourceKey)
    if (hit) return { ticket: hit, created: false }
    const row = { id: `t${made.rows.length + 1}`, sourceKey: d.sourceKey, state: 'ready', result: null, createdAt: new Date(), title: d.title, basis: d.basis }
    made.rows.push(row)
    return { ticket: row, created: true }
  },
}))
import { STAGES, missingStage, nextStage, parseStageKey, stageDraft, stageKey } from '../stage-road'
import { fileStage } from '../tick'

const INTAKE = '## Intake\n\nThe player walks in.\n'
const pipe = (...lines: string[]) => `${INTAKE}\n## Pipeline\n\n${lines.map(l => `- ${l}`).join('\n')}\n`
const t = (stage: string, round: number, state: string, day = 1) => ({ sourceKey: `stage:s:${stage}:${round}`, state, result: null, createdAt: new Date(2026, 10, day) })

describe('restock road', () => {
  it('uses the router order, game frame included', () => expect([...STAGES]).toEqual(['intake', 'game frame', 'spec', 'roles', 'falsify', 'assets', 'art']))
  it('round-trips the sourceKey, with a space-free slug', () => {
    expect(stageKey('s', 'game frame', 2)).toBe('stage:s:game-frame:2')
    expect(parseStageKey('stage:s:game-frame:2')).toEqual({ strand: 's', stage: 'game frame', round: 2 })
    expect(parseStageKey('next-look:s:1')).toBeNull()
  })
  it('names intake when the sheet has none', () => expect(missingStage('# s\n')).toBe('intake'))
  it('names the game frame once intake is there', () => expect(missingStage(pipe())).toBe('game frame'))
  it('names spec once the game frame line is there', () => expect(missingStage(pipe('game frame: council/x.md'))).toBe('spec'))
  it('walks roles, falsify, assets', () => {
    expect(missingStage(pipe('game frame: a', 'spec: b'))).toBe('roles')
    expect(missingStage(pipe('game frame: a', 'spec: b', 'roles: c'))).toBe('falsify')
    expect(missingStage(pipe('game frame: a', 'spec: b', 'roles: c', 'falsify: d'))).toBe('assets')
  })
  it('counts an art line as assets, as next_stage.py does, and ends at art', () => {
    expect(missingStage(pipe('game frame: a', 'spec: b', 'roles: c', 'falsify: d', 'art: e'))).toBeNull()
  })
  it('files the first missing stage, round 1', () => expect(nextStage('s', pipe('game frame: a'), [])).toEqual({ stage: 'spec', round: 1 }))
  it('files nothing while a ticket for the strand is open', () => expect(nextStage('s', pipe('game frame: a'), [t('spec', 1, 'ready')])).toBeNull())
  it('refiles a stage a done ticket left missing, next round', () => expect(nextStage('s', pipe('game frame: a'), [t('spec', 1, 'done')])).toEqual({ stage: 'spec', round: 2 }))
  it('stops after three tickets for a stage still missing', () =>
    expect(nextStage('s', pipe('game frame: a'), [t('spec', 1, 'done'), t('spec', 2, 'done'), t('spec', 3, 'done')])).toEqual({ stop: true }))
  it('carries the chapter1 spec note', () => expect(stageDraft('chapter1-demo', 'spec', 1, new Date()).brief).toMatch(/Heaven sect to calrunia\/world\.yaml/))
  it('drafts a ready claude ticket with cost and recheck', () => {
    const d = stageDraft('s', 'spec', 1, new Date(2026, 10, 30))
    expect(d.sourceKey).toBe('stage:s:spec:1')
    expect(d.basis.costUsd).toBe(1.25)
    expect(d.brief).toMatch(/recheck/)
  })
})

describe('fileStage on chapter1-demo', () => {
  beforeEach(() => { made.rows.length = 0 })
  const db = () => ({
    workTicket: {
      findMany: async (q: { where: { sourceKey?: unknown; title?: unknown } }) =>
        q.where.title ? [] : made.rows.map(r => ({ ...r, basis: r.basis })),
    },
  }) as never
  it('files the spec ticket once, and nothing on a second run', async () => {
    store.sheet = pipe('game frame: council/callsheets/pipeline/chapter1-demo/game-frame.md')
    const now = new Date('2026-12-01T22:00:00Z')
    const first = await fileStage(db(), now)
    expect(first).toBe('t1')
    expect(made.rows.map(r => r.sourceKey)).toEqual(['stage:chapter1-demo:spec:1'])
    expect(await fileStage(db(), new Date('2026-12-01T23:00:00Z'))).toBeNull()
    expect(made.rows).toHaveLength(1)
  })
  it('files nothing when the callsheet is not in the store', async () => {
    store.sheet = null
    expect(await fileStage(db(), new Date())).toBeNull()
  })
})
