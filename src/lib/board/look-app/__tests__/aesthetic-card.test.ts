import { describe, expect, it } from 'vitest'
import { answerBody, lookView } from '../view'

const revision = 'a'.repeat(64)
const row = {
  kind: 'questions', look: true, cardKind: 'aesthetic', q: 'What lands in this farm?',
  ticket: 'cmy6i7hql0yyf9o99paeaz37r', candidateRevision: revision,
  href: `https://bars-engine.vercel.app/live/surveyor-field-001/candidate/refine.html?v=${revision}`,
  before: 'https://bars-engine.vercel.app/live/surveyor-field-001/candidate/compare.html',
  parts: [{ v: 'ground', label: 'Ground & plots' }, { v: 'marker', label: 'Plot marker' }],
  options: [{ v: 'review', label: 'Review this candidate' }],
}
const view = lookView('surveyor-feedback-look-1', row, null)
const valid = { move: 'aesthetic-feedback', marks: [
  { part: 'ground', intent: 'keep', satisfaction: 4 },
  { part: 'marker', intent: 'adjust', satisfaction: 2 },
], charges: [{ feeling: 'Excitement', strength: 3 }] }

describe('owner aesthetic feedback', () => {
  it('binds the signed look answer to its visual revision and ticket without minting', () => {
    const result = answerBody(view, { play: valid }, 'board-page', new Date('2026-12-27T20:00:00Z'))
    expect('body' in result).toBe(true)
    if (!('body' in result)) return
    expect(result.body.source).toEqual({ look: view.id, ticket: row.ticket, candidateRevision: revision, href: row.href })
    expect(result.body.marks).toEqual(valid.marks)
    expect(result.body.charges).toEqual(valid.charges)
    expect(result.body).not.toHaveProperty('award')
  })
  it('seals the dissatisfied feelings offered by the shared cultivation card', () => {
    const play = { ...valid, charges: [
      { feeling: 'Frustration', strength: 3 },
      { feeling: 'Apathy', strength: 3 },
      { feeling: 'Craving', strength: 3 },
    ] }
    const result = answerBody(view, { play }, 'board-page')
    expect(result).toHaveProperty('body')
    if ('body' in result) expect(result.body.charges).toEqual(play.charges)
  })
  it('refuses an unheld part, duplicate mark, out-of-range score and unknown feeling', () => {
    for (const play of [
      { ...valid, marks: [{ part: 'invented', intent: 'keep', satisfaction: 4 }] },
      { ...valid, marks: [valid.marks[0], valid.marks[0]] },
      { ...valid, marks: [{ part: 'marker', intent: 'adjust', satisfaction: 6 }] },
      { ...valid, charges: [{ feeling: 'Minted Vibeulon', strength: 5 }] },
    ]) expect(answerBody(view, { play }, 'board-page')).toHaveProperty('error')
  })
  it('refuses a look with no exact source revision', () => {
    const unpinned = lookView('surveyor-feedback-look-1', { ...row, candidateRevision: '' }, null)
    expect(answerBody(unpinned, { play: valid }, 'board-page')).toHaveProperty('error')
  })
})
