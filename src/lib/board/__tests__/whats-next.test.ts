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
    expect(a.text.split('\n')[0]).toBe('His: Answer "Where do keys go?". It is the top open decision. Nothing blocks it.')
  })

  const waiting = { held: [{ id: 'amend', title: 'Amend a ticket', why: '' }], blockersDone: ['amend'],
    blocks: [{ from: 'ticket:old', to: 'ticket:amend' }], results: { 'ticket:old': 'Closed. bars-engine #1421 holds the change.' } }

  it('2026-12-25: a closed ticket whose pull request never merged clears no hold', () => {
    const a = whatsNext({ ...base, ...waiting, pulls: [pr(1421, { state: 'open', merged: false })] })
    expect(a.mine).toBeNull()
    expect(a.unseen.join(' ')).toContain('bars-engine#1421, named by closed ticket old, has not merged')
  })

  it('clears it once that pull request merged, and says which it read', () => {
    const a = whatsNext({ ...base, ...waiting, pulls: [pr(1421, { state: 'closed', merged: true })] })
    expect(a.mine).toMatchObject({ ref: 'ticket:amend', why: 'What it waits on is finished, and bars-engine#1421 merged.' })
  })

  it('says it could not read it, and does not clear on a result that names nothing', () => {
    expect(whatsNext({ ...base, ...waiting }).unseen.join(' ')).toContain('could not be read')
    const bare = whatsNext({ ...base, ...waiting, results: { 'ticket:old': 'Done.' } })
    expect([bare.mine, bare.unseen.join(' ').includes('names no pull request')]).toEqual([null, true])
    expect(whatsNext({ ...base, ...waiting, results: { 'ticket:old': 'No code change was needed.' } }).mine?.ref).toBe('ticket:amend')
  })

  it('reports a held ticket whose own pull request merged as shipped and waiting to be closed', () => {
    const merged = [pr(1589, { state: 'closed', merged: true })]
    const t = { id: 'amend', title: 'Amend a ticket', why: 'waiting on merge: bars-engine #1589' }
    for (const snap of [{ held: [t] }, { held: [{ ...t, why: '' }], own: { amend: ['pr:johnair01/bars-engine#1589'] } }]) {
      const a = whatsNext({ ...base, ...snap, pulls: merged })
      expect(a.mine?.why).toBe('It shipped: bars-engine#1589 merged and it is waiting to be closed.')
    }
    expect(whatsNext({ ...base, held: [t], pulls: [pr(1589, { state: 'open', merged: false })] }).mine).toBeNull()
  })

  const today = '2026-12-26'
  const step = { id: 'keys', do: 'Make new keys', due: '2026-12-25' }

  it('2026-12-26: names his step that is past due before the top decision', () => {
    const a = whatsNext({ ...base, today, steps: [step], decision: { id: 'd', title: 'Land?', ask: '' } })
    expect(a.yours?.ref).toBe('step:keys')
    expect(a.text).toContain('His steps: 1 open, 1 past due.')
    expect(whatsNext({ ...base, today, steps: [{ ...step, due: '2026-12-28' }] }).text).toContain('0 past due; next due 2026-12-28')
  })

  it('2026-12-26: a full queue with no batch ticket is the next move, ahead of any ready ticket', () => {
    const ready = [{ id: 'card', title: 'Charge card', goal: true }]
    const a = whatsNext({ ...base, ready, batch: null, queue: { counted: 6, waiting: 1, unsure: 0 } })
    expect(a.mine?.ref).toBe('queue')
    expect(a.text).toContain('Ship queue: 6 of 5 count, 1 labelled do not.')
  })

  it('continues an answered held batch on its carrier without asking him again', () => {
    const batch = { id: 'b', n: 13, state: 'held', answered: true }
    const a = whatsNext({ ...base, batch })
    expect(a.yours).toBeNull()
    expect(a.mine).toMatchObject({ ref: 'ticket:b', do: expect.stringContaining('Continue ship batch 13') })
    expect(a.text).not.toContain('Answer the ship question for batch 13')
  })

  it('follows the batch ticket: read it, wait on him, then ship it', () => {
    const batch = { id: 'b', n: 7, state: 'ready', answered: false }
    expect(whatsNext({ ...base, batch }).mine?.do).toBe('Read ship batch 7.')
    expect(whatsNext({ ...base, batch: { ...batch, state: 'held' } }).yours?.ref).toBe('row:ship-batch-7')
    expect(whatsNext({ ...base, batch: { ...batch, answered: true } }).mine?.do).toBe('Ship batch 7.')
    expect(whatsNext({ ...base, batch: { ...batch, state: 'claimed' } }).mine).toBeNull()
  })
})
