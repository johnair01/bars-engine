import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/board/store', () => ({ latestDoc: vi.fn(), latestDocs: vi.fn() }))

import { openFrom, isLookHead } from '../mcp-reads'
import { lookUrl } from '../look-app/link'

const head = (id: string, extra: Record<string, unknown> = {}) => ({
  collection: 'rows', doc_id: id, kind: 'questions', q: 'Which?', name: null, choice: null, choices: null, steer: null,
  deferred: null, rounds: null, body: null, decision: null, saved_at: null, received_at: new Date('2026-12-10T00:00:00Z'), ...extra,
}) as never

describe('list_open look links', () => {
  it('names the look page for a look row and none for a plain question', () => {
    const open = openFrom([head('mph-look-2', { look: 'true' }), head('plain-q'), head('named-look-1')], 10)
    const by = Object.fromEntries(open.questions.map((x) => [x.id, x]))
    expect(by['mph-look-2'].link).toBe(lookUrl('mph-look-2'))
    expect(by['named-look-1'].link).toBe(lookUrl('named-look-1'))
    expect(by['plain-q'].link).toBeUndefined()
    expect(lookUrl('mph-look-2')).toMatch(/\/board\/look\/mph-look-2$/)
  })
  it('flags by the look field or the -look-N name', () => {
    expect(isLookHead('x', 'true')).toBe(true)
    expect(isLookHead('x-look-3')).toBe(true)
    expect(isLookHead('x')).toBe(false)
  })
})
