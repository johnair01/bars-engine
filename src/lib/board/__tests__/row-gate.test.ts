import { describe, expect, it } from 'vitest'
import { gateRow, ticketReportsFailure, type GateStore, type SiblingRow, type TicketLite } from '../row-gate'

const store = (o: { exists?: string[]; sibs?: SiblingRow[]; tickets?: TicketLite[] } = {}): GateStore => ({
  exists: async id => (o.exists ?? []).includes(id),
  candidates: async () => o.sibs ?? [],
  openTickets: async () => o.tickets ?? [],
})
const good = { kind: 'questions', pass: 'p1', q: 'Which door opens first?', faces: ['sage'], eye: 'taste', ontology: 'decision', strand: 'doors', options: [{ v: 'a', label: 'A' }] }
const sib = (id: string, data: Record<string, unknown>, open = true): SiblingRow => ({ id, data: { kind: 'questions', ...data }, open })

describe('board gate', () => {
  it('lets a complete question through', async () => { expect(await gateRow('doors-q-1', good, store())).toEqual([]) })
  it('refuses a question without eye or ontology kind', async () => {
    const r = await gateRow('doors-q-1', { ...good, eye: undefined, ontology: 'misc' }, store())
    expect(r.join(' ')).toMatch(/`eye`/); expect(r.join(' ')).toMatch(/`ontology`/)
    expect(await gateRow('doors-q-1', { ...good, eye: 'because' }, store())).toHaveLength(1)
  })
  it('refuses a question with no strand, and derives a look strand from its id', async () => {
    expect((await gateRow('x-q-1', { ...good, strand: undefined }, store())).join()).toMatch(/`strand`/)
    expect(await gateRow('doors-look-1', { ...good, strand: undefined, look: true }, store())).toEqual([])
  })
  it('requires every open sibling of the strand in supersedes', async () => {
    const s = store({ sibs: [sib('doors-q-0', { strand: 'doors', q: 'old', pass: 'p0' }), sib('doors-q-old', { strand: 'doors' }, false), sib('other-q', { strand: 'other' })] })
    expect((await gateRow('doors-q-1', good, s)).join()).toMatch(/doors-q-0/)
    expect(await gateRow('doors-q-1', { ...good, supersedes: ['doors-q-0'] }, s)).toEqual([])
  })
  it('refuses a duplicate of an open row on q and pass, not a closed one or another pass', async () => {
    const dupe = { strand: 'elsewhere', q: ' which DOOR opens first? ', pass: 'p1' }
    expect((await gateRow('doors-q-2', good, store({ sibs: [sib('d0', dupe)] }))).join()).toMatch(/repeats the open row d0/)
    expect(await gateRow('doors-q-2', good, store({ sibs: [sib('d0', dupe, false)] }))).toEqual([])
    expect(await gateRow('doors-q-2', good, store({ sibs: [sib('d0', { ...dupe, pass: 'p2' })] }))).toEqual([])
  })
  it('refuses a look while a ticket on its strand reports a failing check', async () => {
    const t = { id: 't1', state: 'held', title: 'Fix doors', result: 'check failed: arms clip', basis: {} }
    expect((await gateRow('doors-look-2', { ...good, look: true }, store({ tickets: [t] }))).join()).toMatch(/ticket t1/)
    expect(await gateRow('doors-look-2', { ...good, look: true }, store({ tickets: [{ ...t, result: 'all checks pass' }] }))).toEqual([])
    expect(await gateRow('doors-look-2', { ...good, look: true }, store({ tickets: [{ ...t, title: 'Fix windows' }] }))).toEqual([])
  })
  it('reads structured failing checks', () => {
    expect(ticketReportsFailure({ id: 't', state: 'ready', basis: { strand: 's', checks: [{ ok: false }] } }, 's')).toBe(true)
    expect(ticketReportsFailure({ id: 't', state: 'ready', basis: { strand: 's', check: 'failing' } }, 's')).toBe(true)
    expect(ticketReportsFailure({ id: 't', state: 'ready', basis: { strand: 'z', check: 'failing' } }, 's')).toBe(false)
  })
  it('refuses round 4 without a named taste gap', async () => {
    const look = { ...good, look: true, strand: undefined }
    expect((await gateRow('doors-look-4', look, store())).join()).toMatch(/tasteGap/)
    expect(await gateRow('doors-look-4', { ...look, tasteGap: 'the sleeve read is his call' }, store())).toEqual([])
    expect(await gateRow('doors-look-3', look, store())).toEqual([])
  })
  it('refuses new causes rows but not an edit, a receipt or a backfill', async () => {
    const c = { kind: 'causes', desc: 'x' }
    expect((await gateRow('c-1', c, store())).join()).toMatch(/causes rows are closed/)
    expect(await gateRow('c-1', c, store({ exists: ['c-1'] }))).toEqual([])
    expect(await gateRow('c-1', { ...c, backfill: true }, store())).toEqual([])
    expect(await gateRow('r-1', { kind: 'questions', receipt: true, q: 'x' }, store())).toEqual([])
  })
  it('does not gate an edit of an existing question, or other row kinds', async () => {
    expect(await gateRow('doors-q-1', { kind: 'questions', q: 'x' }, store({ exists: ['doors-q-1'] }))).toEqual([])
    expect(await gateRow('t-1', { kind: 'terms', term: 'a', plain: 'b' }, store())).toEqual([])
  })
})
