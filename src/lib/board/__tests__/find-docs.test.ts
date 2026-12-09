import { describe, expect, it } from 'vitest'
import { matchDocs, words, type DocHead } from '../find-docs'

const sitStand: DocHead = {
  docId: 'foundry-inheritance-001-sit-stand', title: 'Foundry Inheritance 001 — Sit / Stand',
  path: 'council/research/foundry-inheritance-001-sit-stand.md', kind: 'research', status: 'draft',
  body: '# Foundry Inheritance Experiment 001 — Sit / Stand\nStatus: draft; image publication pending.',
  receivedAt: '2026-11-30T10:00:00Z',
}
const other: DocHead = {
  docId: 'research-2026-11-30-foundry-exp003-embodied-validation-rev3-README', title: null, path: null, kind: 'research',
  status: null, body: 'Baseline on warrior v2. Sit and stand are not covered.', receivedAt: '2026-11-30T12:00:00Z',
}
const pass: DocHead = { docId: 'pass-1', title: null, path: null, kind: 'pass', status: null, body: 'unrelated', receivedAt: '2026-11-29T00:00:00Z' }

describe('words', () => {
  it('reads punctuation, dashes and slashes as breaks', () => {
    expect(words('Foundry Inheritance 001 — Sit / Stand')).toEqual(['foundry', 'inheritance', '001', 'sit', 'stand'])
    expect(words('sit_stand sit-stand')).toEqual(['sit', 'stand', 'sit', 'stand'])
  })
})

describe('matchDocs', () => {
  it('finds a record by its whole title, though its id follows no pattern', () => {
    const hits = matchDocs([pass, other, sitStand], { query: 'Foundry Inheritance 001 — Sit / Stand' })
    expect(hits.map((h) => h.docId)).toEqual(['foundry-inheritance-001-sit-stand'])
  })

  it('requires every word and ranks id/title hits above body hits', () => {
    const hits = matchDocs([other, sitStand], { query: 'sit stand' })
    expect(hits.map((h) => h.docId)).toEqual(['foundry-inheritance-001-sit-stand', other.docId])
    expect(matchDocs([other, sitStand], { query: 'sit stand kneeling' })).toEqual([])
  })

  it('answers id, title, kind, status, path and a snippet, never the whole body', () => {
    const [hit] = matchDocs([sitStand], { query: 'inheritance' })
    expect(hit).toMatchObject({ docId: sitStand.docId, title: sitStand.title, kind: 'research', status: 'draft', path: sitStand.path })
    expect(hit.snippet?.length).toBeLessThanOrEqual(200)
    expect(hit).not.toHaveProperty('body')
  })

  it('filters by kind and status, and lists newest first with no query', () => {
    expect(matchDocs([pass, other, sitStand], { kind: 'RESEARCH' }).map((h) => h.docId)).toEqual([other.docId, sitStand.docId])
    expect(matchDocs([pass, other, sitStand], { status: 'draft' }).map((h) => h.docId)).toEqual([sitStand.docId])
  })

  it('caps the limit', () => {
    expect(matchDocs([pass, other, sitStand], { limit: 1 })).toHaveLength(1)
  })
})

describe('matchDocs retrieval as BAR', () => {
  const bar: DocHead = { docId: 'bar-1', title: null, path: null, kind: 'bar', status: null, body: 'a bar', receivedAt: '2026-12-08T00:00:00Z' }
  it('as bar answers bars and research, never other kinds', () => {
    expect(matchDocs([pass, bar, other], { as: 'bar' }).map((h) => h.docId).sort()).toEqual([bar.docId, other.docId].sort())
  })
  it('kind research stays research only, and kind bar stays bar only', () => {
    expect(matchDocs([pass, bar, other], { kind: 'research' }).map((h) => h.docId)).toEqual([other.docId])
    expect(matchDocs([pass, bar, other], { kind: 'bar' }).map((h) => h.docId)).toEqual(['bar-1'])
  })
})
