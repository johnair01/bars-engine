import { describe, expect, it } from 'vitest'
import { cleanContract, contractFromBrief, contractGaps, contractLine, contractOf, laneTakes, lanesForContract } from '../contract'

const full = { repo: 'johnair01/bars-engine', files: ['src/a.ts'], done: 'The check passes.', goal: 'career-q1' }

describe('ticket contract', () => {
  it('reads repo, files, done and goal lines from a brief', () => {
    const c = contractFromBrief('Do the thing.\nrepo: `johnair01/bars-engine`\nfiles: src/a.ts, src/b.ts\n- done: tests pass\ngoal: career-q1')
    expect(c).toEqual({ repo: 'johnair01/bars-engine', files: ['src/a.ts', 'src/b.ts'], done: 'tests pass', goal: 'career-q1' })
  })

  it('lets the basis win over the brief', () => {
    expect(contractOf({ contract: { repo: 'a/b' } }, 'repo: c/d\ndone: x').repo).toBe('a/b')
    expect(contractOf({ contract: { repo: 'a/b' } }, 'repo: c/d\ndone: x').done).toBe('x')
  })

  it('names every gap, and a repo that is not owner/name is a gap', () => {
    expect(contractGaps({})).toEqual(['repo', 'files', 'done', 'goal'])
    expect(contractGaps({ ...full, repo: 'bars-engine' })).toEqual(['repo'])
    expect(contractGaps(full)).toEqual([])
    expect(cleanContract({ files: 'a, ,b' }).files).toEqual(['a', 'b'])
  })

  it('keeps an incomplete ticket out of freebuff and deepai only', () => {
    expect(lanesForContract(['claude', 'freebuff'], {})).toEqual(['claude'])
    expect(lanesForContract(['freebuff'], {})).toEqual(['claude'])
    expect(lanesForContract(['zo'], {})).toEqual(['zo'])
    expect(lanesForContract(['freebuff', 'claude'], full)).toEqual(['freebuff', 'claude'])
    expect(laneTakes('freebuff', { ...full, goal: undefined })).toBe(true)
    expect(laneTakes('deepai', { repo: 'a/b' })).toBe(false)
  })

  it('says what a ticket lacks in one line', () => {
    expect(contractLine(full)).toMatch(/complete/)
    expect(contractLine({ ...full, goal: undefined })).toMatch(/Any lane/)
    expect(contractLine({})).toMatch(/Freebuff and DeepAI skip it/)
  })
})

import { freebuffBatch, freebuffLaunch, type HumanStartChild } from '../contract'
import { freebuffBatchThreshold, projectFreebuffDeck, stagedFreebuffLaunch } from '../harbour-send'
import type { Db } from '../queue-shared'
const child = (id: string, files = ['src/' + id + '.ts']): HumanStartChild => ({
  id, title: id, lane: 'freebuff', state: 'ready', brief: '', campaign: 'campaign-a',
  basis: { contract: { ...full, files }, campaign: 'campaign-a', blockedOn: [] },
  prerequisites: 'verified', authority: 'verified',
})

describe('attended Freebuff launch', () => {
  it('preserves the exact contract and never grants execution authority', () => {
    const row = child('a'), snapshot = structuredClone(row)
    expect(freebuffLaunch(row)).toMatchObject({ state: 'awaiting-human-start', executionAuthorized: false, humanStartRequired: true, contract: { ...full, files: ['src/a.ts'] } })
    expect(stagedFreebuffLaunch(row)?.prompt).toContain('work_begin')
    expect(stagedFreebuffLaunch({ ...row, state: 'claimed' })).toBeNull()
    expect(row).toEqual(snapshot)
  })
  it('deterministically batches only compatible explicit campaign children', () => {
    const a = child('a'), b = child('b')
    expect(freebuffBatch([a, b], 2)).toEqual(freebuffBatch([b, a], 2))
    expect(freebuffBatch([a, b], 2).batches[0].children.map(c => c.id)).toEqual(['a', 'b'])
    expect(freebuffBatch([a, b], 3).batches).toEqual([])
    expect(freebuffBatch([a, { ...b, campaign: undefined }], 2).batches).toEqual([])
    expect(freebuffBatch([a, child('b', ['src/**'])], 2).batches).toEqual([])
    expect(freebuffBatch([a, { ...b, authority: 'unknown' }], 2).batches).toEqual([])
    expect(() => freebuffBatch([a, a], 2)).toThrow('duplicate')
    expect(() => freebuffBatch([a, b], 1)).toThrow('threshold')
  })
  it('uses explicit deployment threshold only', () => {
    expect(freebuffBatchThreshold('')).toBeNull()
    expect(freebuffBatchThreshold('2')).toBe(2)
    expect(freebuffBatchThreshold('1')).toBeNull()
    expect(freebuffBatchThreshold('2.5')).toBeNull()
  })
  it('requires actual graph bindings and disjoint claimed scope with a read-only DB', async () => {
    const rows = [child('a'), child('b')]
    const edges = rows.map(c => ({ fromNode: 'ticket:' + c.id, toNode: 'record:campaign-a', kind: 'serves' }))
    let claims: unknown[] = []
    const db = { boardEdge: { findMany: async () => edges }, workTicket: { findMany: async () => claims } } as unknown as Db
    const verified = await projectFreebuffDeck(db, rows, 2)
    expect(verified.batches).toHaveLength(1)
    expect(verified.batches[0].executionAuthorized).toBe(false)
    claims = [{ ...child('c', ['src/**']), state: 'claimed' }]
    expect((await projectFreebuffDeck(db, rows, 2)).batches).toEqual([])
    claims = []
    edges.pop()
    expect((await projectFreebuffDeck(db, rows, 2)).batches).toEqual([])
    expect((await projectFreebuffDeck({} as Db, rows, 2)).batches).toEqual([])
  })
})
