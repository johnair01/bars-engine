import { describe, expect, it } from 'vitest'
import { cleanContract, contractFromBrief, contractGaps, contractLine, contractOf, laneTakes, lanesForContract, ticketLine } from '../contract'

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

describe('the line a ticket answers', () => {
  const now = new Date('2027-01-01T23:29:00Z'), full = { repo: 'a/b', files: ['x'], done: 'Tests pass.', goal: 'g' }
  it('says a claimed ticket is taken, and never that any lane may take it', () => {
    const line = ticketLine({ state: 'claimed', claimedBy: 'claude:chat-1', leaseUntil: new Date('2027-01-01T23:36:00Z') }, full, now)
    expect(line).toMatch(/^TAKEN: claude:chat-1 .*until 2027-01-01T23:36Z/)
    expect(line).not.toMatch(/any lane may take it/i)
  })
  it('reads as before once the claim has lapsed, or with none', () => {
    for (const t of [{ state: 'ready' }, { state: 'claimed', claimedBy: 'c', leaseUntil: new Date('2027-01-01T23:00:00Z') }])
      expect(ticketLine(t, full, now)).toBe(contractLine(full))
  })
})
