import { describe, expect, it } from 'vitest'
import { waitedPulls, whatsNext, type NextSnapshot } from '../whats-next'
import type { Pull } from '../pr-state'

const base: NextSnapshot = { loops: [], held: [], ready: [], blocks: [], open: () => true, blockersDone: [], pulls: [], decision: null, unread: [] }
const pr = (n: number, over: Partial<Pull>): Pull => ({ node: `pr:johnair01/bars-engine#${n}`, readAt: '2026-12-24', ...over })
const boxHold = { id: 'box', title: 'Prove box_exec through the board', why: 'blocked: bars #1404 is open and not merged' }

describe('whats_next', () => {
  it('2026-12-24: GitHub refuses the server, so it says the pull requests were not read', () => {
    const a = whatsNext({ ...base, held: [boxHold], pulls: [pr(1404, { unread: 'GitHub answered 401' })] })
    expect(a.mine).toBeNull()
    expect(a.unseen.join(' ')).toContain('bars-engine#1404 (ticket box)')
    expect(a.text).toContain('your own GitHub tools')
  })

  it('2026-12-24: once the pull request reads as merged, it names the hold to check', () => {
    const a = whatsNext({ ...base, held: [boxHold], pulls: [pr(1404, { state: 'closed', merged: true })] })
    expect(a.mine).toMatchObject({ ref: 'ticket:box', why: 'bars-engine#1404 merged, and it was waiting on that.' })
  })

  it('leaves a hold alone while any pull request it waits on is unmerged', () => {
    const why = 'Waits on bars #1286/#1284 shipping'
    expect(waitedPulls(why)).toEqual(['pr:johnair01/bars-engine#1286', 'pr:johnair01/bars-engine#1284'])
    const a = whatsNext({ ...base, held: [{ id: 't', title: 'x', why }], pulls: [pr(1286, { merged: true }), pr(1284, { merged: false })] })
    expect(a.mine).toBeNull()
  })

  it('finishes the caller loop before anything else', () => {
    const a = whatsNext({ ...base, loops: [{ ticketId: 'l', title: 'Mine', stage: 'Grow Up' }], blockersDone: ['box'], held: [boxHold] })
    expect(a.mine?.ref).toBe('ticket:l')
  })

  it('takes the ready ticket that makes the most ready, and never a blocked one', () => {
    const ready = [{ id: 'old', title: 'Old', goal: true }, { id: 'key', title: 'Key', goal: true }]
    const blocks = [{ from: 'ticket:key', to: 'ticket:a' }, { from: 'ticket:key', to: 'ticket:b' }]
    expect(whatsNext({ ...base, ready, blocks }).mine?.ref).toBe('ticket:key')
    expect(whatsNext({ ...base, ready: [ready[0]], blocks: [{ from: 'record:r', to: 'ticket:old' }], open: () => null }).mine).toBeNull()
  })

  it('gives him the top decision in its own line', () => {
    const a = whatsNext({ ...base, decision: { id: 'secrets-paste-1', title: 'Where do keys go?', ask: '' } })
    expect(a.yours?.ref).toBe('row:secrets-paste-1')
    expect(a.text.split('\n')[0]).toBe('His: Answer "Where do keys go?". It is the top open decision.')
  })
})
