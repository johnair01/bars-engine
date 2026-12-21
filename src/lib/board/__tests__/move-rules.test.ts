import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkMove, framesOf, moveKey, nextMove, parseMoveRecord, type MoveContext, type MoveRecord } from '../move-rules'
import { chargesFromRolls, type RolledFace } from '../charges-from-rolls'
import { MOVE_SCHEMAS } from '../../../../scripts/export-move-schemas'

/**
 * NPG-15: every fixture in fixtures/moves is a { ledger, record?, ctx?, expect } case from the work packet
 * (records/new-player-graph-npg-15, "Cases the fixtures must hold"), numbered as the packet numbers them; `x-` cases add
 * the edges the packet's rules imply. Zo's own cases (record new-player-graph-npg-15-fixtures) were not on the board, so
 * these come from the packet. Packet cases 19 and 20 are in charges-from-rolls.test.ts; 17 and 18 in the route test.
 */
const DIR = path.join(__dirname, 'fixtures', 'moves')
type Expect = { ok: true } | { ok: false; reason: string } | { next: string; needs?: string[]; needsInclude?: string[] }
type Fixture = { ledger: unknown[]; record?: unknown; ctx?: MoveContext; frame?: string; expect: Expect }

const fixtures = readdirSync(DIR).filter(f => f.endsWith('.json'))
  .map(f => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(path.join(DIR, f), 'utf8'))] as const)
  .filter((e): e is readonly [string, Fixture] => !!e[1] && typeof e[1] === 'object' && 'expect' in e[1])

const ledgerOf = (rows: unknown[]): MoveRecord[] => rows.map(r => {
  const p = parseMoveRecord(r)
  if (!p.ok) throw new Error(`fixture ledger row does not parse: ${p.reasons.join('; ')}`)
  return p.record
})

describe('move rules: the packet fixtures', () => {
  it('holds every numbered packet case it owns', () => {
    const names = fixtures.map(([n]) => n)
    for (const n of ['01', '02', '03', '04a', '04b', '05', '06', '07', '08', '09a', '09b', '10', '11', '12', '13', '14a', '14b', '15a', '15b', '16', '21',
      'f01', 'f02', 'f03', 'f04', 'f05', 'f06', 'f07', 'f08', 'l01', 'l02', 'l03', 'l04', 'l05', 'l06'])
      expect(names.some(x => x.startsWith(`${n}-`)), n).toBe(true)
  })

  for (const [name, f] of fixtures) {
    it(name, () => {
      const ledger = ledgerOf(f.ledger)
      const e = f.expect
      if ('next' in e) {
        const n = nextMove(ledger, f.frame)
        expect(n.next).toBe(e.next)
        if (e.needs) expect(n.needs).toEqual(e.needs)
        for (const need of e.needsInclude ?? []) expect(n.needs).toContain(need)
        return
      }
      const parsed = parseMoveRecord(f.record)
      const verdict = parsed.ok ? checkMove(ledger, parsed.record, f.ctx ?? { actor: 'agent' }) : { ok: false as const, reasons: parsed.reasons }
      if (e.ok) expect(verdict).toEqual({ ok: true })
      else {
        expect(verdict.ok).toBe(false)
        if (!verdict.ok) expect(verdict.reasons.join(' | ')).toContain(e.reason)
      }
    })
  }
})

describe('move rules: the rest', () => {
  it('reads every spelling of a move (case 15)', () => {
    for (const s of ['wake_up', 'Wake Up', 'wake-up', 'wakeUp', 'WAKEUP']) expect(moveKey(s)).toBe('wakeUp')
    expect(moveKey('sleep')).toBeNull()
  })

  it('checks a BAR by order only, and the log by order and content', () => {
    const w = parseMoveRecord({ move: 'wakeUp', cites: ['t'] })
    if (!w.ok) throw new Error('parse')
    expect(checkMove([], { move: 'openUp' }, { actor: 'agent' }, { orderOnly: true }).ok).toBe(false)
    expect(checkMove([w.record], { move: 'openUp' }, { actor: 'agent' }, { orderOnly: true })).toEqual({ ok: true })
    expect(checkMove([w.record], { move: 'openUp' }, { actor: 'agent' }).ok).toBe(false)
  })

  it('leaves a skip\'s reason and a second Wake Up\'s newFact to the log when checking order only', () => {
    const ledger: MoveRecord[] = [{ move: 'wakeUp', cites: ['t'] }, { move: 'openUp' }]
    expect(checkMove(ledger, { move: 'growUp' }, { actor: 'agent' }, { orderOnly: true })).toEqual({ ok: true })
    expect(checkMove(ledger, { move: 'growUp' }, { actor: 'agent' }).ok).toBe(false)
    expect(checkMove([ledger[0]], { move: 'wakeUp' }, { actor: 'agent' }, { orderOnly: true })).toEqual({ ok: true })
    // Order only still refuses what no reason can cover: passing over Open Up, or moving in a returned frame.
    expect(checkMove([ledger[0]], { move: 'cleanUp' }, { actor: 'agent' }, { orderOnly: true }).ok).toBe(false)
    expect(checkMove([...ledger, { move: 'showUp' }], { move: 'wakeUp' }, { actor: 'agent' }, { orderOnly: true }).ok).toBe(false)
  })

  it('maps two rolls the way the packet\'s example does (case 19)', () => {
    const desired: RolledFace = { grammar: ['Peace', 'Wonder', 'Poignance'] }
    const present: RolledFace = { grammar: ['Triumph', 'Peace', 'Wonder'] }
    const c = chargesFromRolls(desired, present)
    expect([c.q2.feeling, c.q4.feeling]).toEqual(['Poignance', 'Frustration'])
  })
})

describe('frames (NPG-15b)', () => {
  it('lists every frame with its parent and status', () => {
    const ledger = ledgerOf([{ move: 'wakeUp', frame: 'legacy', legacy: true },
      { move: 'wakeUp', cites: ['frame:legacy'] }, { move: 'wakeUp', cites: ['b'], frame: 'bar:bar1', parentFrame: 'root' },
      { move: 'showUp', shows: ['x'], frame: 'bar:bar1' }])
    expect(framesOf(ledger)).toEqual([
      { frame: 'legacy', parent: 'root', status: 'composted', moves: ['wakeUp'] },
      { frame: 'root', parent: null, status: 'open', moves: ['wakeUp'] },
      { frame: 'bar:bar1', parent: 'root', status: 'returned', moves: ['wakeUp', 'showUp'] },
    ])
  })
})

describe('the published move schemas', () => {
  it('match a fresh export from the Zod schemas', () => {
    for (const [file, schema] of Object.entries(MOVE_SCHEMAS)) {
      const committed = JSON.parse(readFileSync(path.join(__dirname, '../../../../schemas/moves', file), 'utf8'))
      expect(committed, `${file} differs from a fresh export: run npx tsx scripts/export-move-schemas.ts`).toEqual(schema())
    }
  })
})
