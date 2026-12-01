import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { EDGES, STAGES, nextStage, parseStageKey, stageDraft, stageKey } from '../stage-road'

const t = (stage: string, round: number, state: string, day: number, result?: string) =>
  ({ sourceKey: `stage:s:${stage}:${round}`, state, result, createdAt: new Date(2026, 10, day) })

describe('restock road', () => {
  it('has an edge for every stage and next walks the list in order', () => {
    STAGES.forEach((s, i) => expect(EDGES[s].next).toBe(STAGES[i + 1] ?? null))
  })
  it('round-trips the sourceKey', () => {
    expect(parseStageKey(stageKey('s', 'plan', 2))).toEqual({ strand: 's', stage: 'plan', round: 2 })
    expect(parseStageKey('next-look:s:1')).toBeNull()
  })
  it('starts a strand with no ticket at its start stage', () => expect(nextStage('s', 'assets', [])).toEqual({ stage: 'assets', round: 1 }))
  it('walks to next after a done stage', () => expect(nextStage('s', 'assets', [t('assets', 1, 'done', 1)])).toEqual({ stage: 'plan', round: 1 }))
  it('files nothing while one is open', () => expect(nextStage('s', 'assets', [t('assets', 1, 'ready', 1)])).toBeNull())
  it('ignores other strands', () => expect(nextStage('other', 'spec', [t('assets', 1, 'ready', 1)])).toEqual({ stage: 'spec', round: 1 }))
  it('follows on_fail after a redirect and bumps the round', () => {
    const r = nextStage('s', 'assets', [t('plan', 1, 'done', 1), t('plan', 1, 'done', 2, 'redirect: too heavy')].map((x, i) => i ? { ...x, sourceKey: 'stage:s:plan:1' } : x))
    expect(r).toEqual({ stage: 'spec', round: 1 })
  })
  it('stops after three redirects in a row', () => {
    const ts = [t('plan', 1, 'done', 1, 'redirect'), t('spec', 1, 'done', 2, 'fail'), t('plan', 2, 'done', 3, 'redirect')]
    expect(nextStage('s', 'assets', ts)).toEqual({ stop: true })
  })
  it('ends at close', () => expect(nextStage('s', 'assets', [t('close', 1, 'done', 1)])).toBeNull())
  it('drafts a ready claude ticket with cost and recheck', () => {
    const d = stageDraft('s', 'plan', 1, new Date(2026, 10, 30))
    expect(d.sourceKey).toBe('stage:s:plan:1')
    expect(d.basis.costUsd).toBe(1.25)
    expect(d.brief).toMatch(/recheck/)
  })
})
