import { describe, expect, it } from 'vitest'
import { chatLines, closingRow, readAnswers } from '../closing-read'
import { rowErrors } from '../rows'

describe('closing read', () => {
  const row = closingRow('t1', 'Count vibeulons', 'Built the count.', { feeling: 'Triumph', strength: 4, why: 'you can see the number' })

  it('is a board question with the agent read first, and never bare', () => {
    expect(rowErrors(row as unknown as Record<string, unknown>)).toEqual([])
    expect(row.options[0].label).toBe('My read: Triumph 4 of 5, because you can see the number')
    expect(closingRow('t1', 'x', 'y').options.length).toBeGreaterThan(1)
  })

  it('hands the chat the question and every option, so the board is never its only home', () => {
    const said = chatLines(row, 'https://example/look')
    for (const o of row.options) expect(said).toContain(o.label)
    expect(said).toContain(row.q)
  })

  it('reads his answer, and his own feeling and number win over the option', () => {
    expect(readAnswers(row, { choice: 'A' })).toEqual([{ landed: true, feeling: 'Triumph', strength: 4 }])
    expect(readAnswers(row, { choice: 'A', steer: 'more like Poignance 2' })).toEqual([{ landed: true, feeling: 'Poignance', strength: 2 }])
    expect(readAnswers(row, { steer: 'not sure' })).toEqual([])
    expect(readAnswers(row, { steer: 'Charge card +3 triumph' })).toEqual([{ landed: true, feeling: 'Triumph', strength: 3 }])
    expect(readAnswers(row, { steer: 'Triumph 4, 2 frustration' }).map((r) => [r.feeling, r.strength])).toEqual([['Triumph', 4], ['Frustration', 2]])
    expect(readAnswers(row, { steer: 'Triumph 4, Frustration 2' }).map((r) => r.feeling)).toEqual(['Triumph', 'Frustration'])
  })
})
