import { describe, expect, it } from 'vitest'
import { auditFrame, auditReceipt, checkMove, framesOf, KNOWN_DICE, nextMove, parseMoveRecord, withReceipt, type MoveRecord } from '../move-rules'
import { replayTicket } from '@/lib/keepers/replay'

/** Receipts (ticket cmy4pqrjl0ug09o99bssmtcem), shaped on the ones written by hand for Quest 1 on 2026-12-26. */
const parse = (raw: unknown): MoveRecord => {
  const p = parseMoveRecord(raw)
  if (!p.ok) throw new Error(p.reasons.join('; '))
  return p.record
}
const die = (faceId: string, grammar: string[]) => ({ die: 'd20', faceId, dieSha: KNOWN_DICE.d20, method: 'test', result: { grammar } })
const OPEN = withReceipt(parse({
  move: 'openUp', plot: { domain: 'SKILLFUL_ORGANIZING', campaign: 'ticket:cmy4oigfd0u4f9o991p29m51z' },
  unpacking: {
    q1: { answer: 'A page filled by who is signed in.', sources: ['chat 2026-12-26'] }, q2: [{ feeling: 'Triumph', origin: 'rolled' }],
    q3: { answer: 'One page for one person.', sources: ['store'] }, q4: [{ feeling: 'Despair', origin: 'rolled' }],
    q5: [{ feeling: 'Triumph', logic: 'a', simulated: true }, { feeling: 'Despair', logic: 'b', simulated: true }], q6: { answer: 'c', simulated: true },
  },
  rolls: [die('aligned-action-001-07', ['Poignance', 'Bliss', 'Triumph']), die('aligned-action-001-03', ['Poignance', 'Bliss', 'Triumph'])],
  answeredBy: { q1: { by: 'person', source: 'chat 2026-12-26' }, q3: { by: 'record' } },
  options: [{ option: 'a board of their own', state: 'folded', why: 'inside the third' }, { option: 'their board plus their campaigns', state: 'offered', why: 'holds both' }],
  stillOpen: ['whose board a visitor sees'],
}), { actor: 'agent' })
const GROW = parse({ move: 'growUp', feedings: [{ face: 'regent', compost: 'record:clean-up-receipt-1', capability: 'Say which record holds' }] })
const SHOW = parse({ move: 'showUp', builds: ['a.ts'], shows: ['https://example.test'], reached: 'picked' })
const without = (r: MoveRecord, k: keyof MoveRecord): MoveRecord => { const c = { ...r }; delete c[k]; return c }

describe('the audit reads a stored receipt back', () => {
  it('passes a complete receipt of each move', () => {
    for (const r of [OPEN, GROW, SHOW]) expect(auditReceipt(JSON.parse(JSON.stringify(r)))).toEqual({ move: r.move, complete: true, gaps: [] })
  })

  it('names each gap in an incomplete one', () => {
    const gaps = (r: MoveRecord) => auditReceipt(r).gaps.join(' | ')
    expect(gaps(without(OPEN, 'plot'))).toContain('plot')
    expect(gaps(without(OPEN, 'options'))).toContain('options')
    expect(gaps(without(OPEN, 'answeredBy'))).toContain('q1, q2, q3, q4, q5, q6')
    expect(gaps(without(GROW, 'feedings'))).toContain('feedings')
    expect(gaps(without(SHOW, 'reached'))).toContain('reached')
  })

  it('refuses a person claimed for an answer the record marks as simulated or rolled', () => {
    const said = { by: 'person' as const, source: 'chat' }
    const bad = { ...OPEN, answeredBy: { ...OPEN.answeredBy, q2: said, q5: said, q6: said } }
    const gaps = auditReceipt(bad).gaps.join(' | ')
    for (const q of ['q2', 'q5', 'q6']) expect(gaps).toContain(`answeredBy.${q} says person`)
  })
})

describe('moves logged before receipts were asked for', () => {
  const old: MoveRecord[] = [{ move: 'wakeUp', cites: ['t'] }, without(without(without(OPEN, 'plot'), 'options'), 'answeredBy'),
    { move: 'growUp', builds: ['a.ts'] }, { move: 'showUp', shows: ['x'] }]

  it('still returns a frame whose Show Up names no stage, and lists the gaps without refusing anything', () => {
    expect(nextMove(old).next).toBe('returned')
    expect(framesOf(old)[0]).toEqual({ frame: 'root', parent: null, status: 'returned', moves: ['wakeUp', 'openUp', 'growUp', 'showUp'] })
    expect(auditFrame(old).gaps.map(g => g.move)).toEqual(['openUp', 'growUp', 'showUp'])
  })
})

describe('after a planted Show Up', () => {
  it('lets the work go back to a Clean Up, and then plant again', () => {
    const ledger = [parse({ move: 'wakeUp', cites: ['t'] }), OPEN, { ...SHOW, reached: 'planted' as const }]
    const clean = parse({ move: 'cleanUp', block: 'a reader found a fault' })
    expect(checkMove(ledger, clean, { actor: 'agent' })).toEqual({ ok: true })
    const again = { ...SHOW, reached: 'planted' as const, skipped: [{ move: 'growUp', reason: 'nothing to feed' }] }
    expect(checkMove([...ledger, clean], again, { actor: 'agent' })).toEqual({ ok: true })
    expect(checkMove(ledger, { ...SHOW, reached: 'planted' }, { actor: 'agent' }).ok).toBe(false)
  })
})

describe('the farm replay reads how far a Show Up reached', () => {
  const at = (d: number) => `2026-12-0${d}T10:00:00.000Z`
  const play = (reached: ('planted' | 'watered' | 'ripened' | 'picked' | undefined)[], frame = 'root') => replayTicket({ id: 't', title: 'T', state: 'ready', doneAt: null,
    moves: [{ move: 'wakeUp', frame: 'root', at: at(1) }, ...(frame === 'root' ? [] : [{ move: 'wakeUp' as const, frame, at: at(1) }]),
      ...reached.map((r, i) => ({ move: 'showUp' as const, frame, at: at(2 + i), ...(r ? { reached: r } : {}) }))] }, '2026-12-03')
  it('leaves a planted BAR growing, ripens one that ripened, and ripens as before when no stage is given', () => {
    expect(play(['planted']).ending).toBe('growing')
    expect(play(['planted', 'ripened']).ending).toBe('ripe')
    expect(play([undefined]).ending).toBe('ripe')
  })
  it('picks a child BAR only once it is picked', () => {
    const picked = (r: Parameters<typeof play>[0]) => play(r, 'bar:child').log.some(l => l.includes('picked bar:child'))
    expect(picked(['ripened'])).toBe(false)
    expect(picked(['ripened', 'picked'])).toBe(true)
  })
})

describe('what each move makes (basic-moves-outputs-ruling-001)', () => {
  const CLEAN = parse({ move: 'cleanUp', block: 'two records disagree' })
  const START = [parse({ move: 'wakeUp', cites: ['t'] }), OPEN, CLEAN]
  const agent = { actor: 'agent' as const }
  const stamped = (r: MoveRecord) => withReceipt(r, agent)

  it('walks the five moves: a Grow Up that names a capability and no build, then a Show Up that names what it built', () => {
    expect(nextMove(START)).toMatchObject({ next: 'growUp' })
    expect(nextMove(START).needs.join(' ')).not.toContain('builds')
    expect(checkMove(START, stamped(GROW), agent)).toEqual({ ok: true })
    const grown = [...START, stamped(GROW)]
    expect(nextMove(grown)).toMatchObject({ next: 'showUp', needs: ['builds (what it made or did)', 'shows', 'reached (planted, watered, ripened, picked)'] })
    expect(checkMove(grown, stamped(SHOW), agent)).toEqual({ ok: true })
    expect(framesOf([...grown, SHOW])[0]).toMatchObject({ status: 'returned', moves: ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] })
  })

  it('refuses a build offered as growth, and a Show Up that names nothing it made', () => {
    const built = checkMove(START, parse({ move: 'growUp', builds: ['a.ts'] }), agent)
    expect(built).toMatchObject({ ok: false, reasons: [expect.stringContaining('makes a capability, not a build')] })
    const empty = checkMove([...START, GROW], without(SHOW, 'builds'), agent)
    expect(empty).toMatchObject({ ok: false, reasons: [expect.stringContaining('names what it made or did (builds)')] })
  })

  it('reads old records back as written: builds kept on a Grow Up, and no gap for a Show Up never asked', () => {
    const oldGrow = parse({ ...GROW, builds: ['commit abc1234'] }), oldShow = without(SHOW, 'builds')
    expect(oldGrow.builds).toEqual(['commit abc1234'])
    expect(auditFrame([...START, oldGrow, oldShow]).gaps).toEqual([])
    expect(auditReceipt(stamped(oldShow)).gaps.join(' ')).toContain('builds')
  })

  it('stamps the record itself, whatever a caller sends', () => {
    expect(stamped(parse({ ...SHOW, outputs: 'mine' })).outputs).toBe('move-outputs/1')
    expect(stamped(parse({ move: 'wakeUp', cites: ['t'] })).outputs).toBeUndefined()
  })
})
