import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MOVES, OPERATIONS } from '@/lib/allyship-deck/move-library'
import { GATEKEEPER_001 as G } from '../fixtures/gatekeeper-001'
import { run } from '../run'
import { apply, replay, start } from '../session'
import { STEPS, type ShadowEvent } from '../types'

const full = (outcome: 'shift_confirmed' | 'partial' | 'no_shift' | 'declined' = 'shift_confirmed', confirmBar = true): ShadowEvent[] => [
  { id: 'e1', type: 'ask' },
  { id: 'e2', type: 'permission', granted: true },
  { id: 'e3', type: 'function', text: 'Keeps the gate shut so nobody is let down.' },
  { id: 'e4', type: 'desire', text: 'To rest and see the garden.' },
  { id: 'e5', type: 'ecology', element: 'metal', state: 'dissatisfied' },
  { id: 'e6', type: 'compassion', lineId: 'intervene-share' },
  { id: 'e7', type: 'reservation', reservations: ['not_capable'], referent: { id: 'not_capable', status: 'confirmed' } },
  { id: 'e8', type: 'evidence', text: 'Last week the ally held it and nothing broke.' },
  { id: 'e9', type: 'choose_quest', questId: 'hand-the-gate' },
  { id: 'e10', type: 'enact', done: true },
  { id: 'e11', type: 'return', outcome },
  { id: 'e12', type: 'harvest', confirmBar },
]

describe('Guardian’s Adventure (shadow-alchemy-inheritance-001)', () => {
  it('1. golden run: full path, shift confirmed, BAR confirmed', () => {
    const t = run(G, 1, full())
    expect(t.lines.every((l) => !l.refused)).toBe(true)
    expect(t.final.ended).toBe('complete')
    expect(t.session.barDraft?.visibility).toBe('private')
    expect(JSON.stringify({ offered: t.offered, lines: t.lines, final: t.final, barDraft: t.session.barDraft })).toMatchSnapshot()
  })

  it('2. replay is byte-identical, and a different seed changes only the offered order', () => {
    expect(JSON.stringify(run(G, 1, full()))).toBe(JSON.stringify(run(G, 1, full())))
    const seeds = new Set([1, 2, 3, 4, 5, 6, 7].map((s) => start(G, s).offered.join(',')))
    expect(seeds.size).toBeGreaterThan(1)
  })

  it('3. stop at each of the twelve steps ends stopped with no draft', () => {
    const events = full()
    STEPS.forEach((step, i) => {
      const r = replay(G, 1, [...events.slice(0, i), { id: 'stop', type: 'stop' }])
      expect(r.ok, step).toBe(true)
      expect(r.session.ended, step).toBe('stopped')
      expect(r.session.barDraft, step).toBeNull()
    })
  })

  it('4. refusal at permission ends declined, with the fixture’s refusal line', () => {
    const t = run(G, 1, [{ id: 'e1', type: 'ask' }, { id: 'e2', type: 'permission', granted: false }])
    expect(t.final.ended).toBe('declined')
    expect(t.final.outcomes.permission).toBe('refused')
    expect(t.lines[1].inhabitant).toBe(G.refusal)
    expect(t.session.barDraft).toBeNull()
  })

  it('5. mixed, none and declined returns reach harvest; without confirmation there is no draft', () => {
    for (const outcome of ['partial', 'no_shift', 'declined'] as const) {
      const kept = replay(G, 1, full(outcome, true))
      expect(kept.session.ended).toBe('complete')
      expect(kept.session.barDraft?.strandMetadata.outcome).toBe(outcome)
      const skipped = replay(G, 1, full(outcome, false))
      expect(skipped.session.ended).toBe('complete')
      expect(skipped.session.barDraft).toBeNull()
    }
  })

  it('6. no altitude, level or stage is stored anywhere, and development is never assessed', () => {
    const t = run(G, 1, full())
    expect(JSON.stringify(t)).not.toMatch(/"[^"]*(altitude|level|stage)[^"]*":/i)
    expect(t.session.outcomes.developmentalChange).toBe('not_assessed')
  })

  it('7–8. the module imports no database, economy or BAR-creation code', () => {
    const dir = join(__dirname, '..')
    const files = [...readdirSync(dir).filter((f) => f.endsWith('.ts')), ...readdirSync(join(dir, 'fixtures')).map((f) => `fixtures/${f}`)]
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8')
      expect(src, f).not.toMatch(/from ['"]@\/lib\/db['"]|lib\/economy|actions\/create-bar|@prisma\/client/)
    }
  })

  it('keeps the six outcome fields apart', () => {
    const t = run(G, 1, full('partial'))
    expect(t.session.outcomes).toEqual({
      recognition: 'recognized',
      permission: 'granted',
      enactment: 'enacted',
      outcome: 'partial',
      capacity: 'shared responsibility',
      developmentalChange: 'not_assessed',
    })
  })

  it('keeps player words out of the public view', () => {
    const t = run(G, 1, full())
    const pub = JSON.stringify(t.final)
    for (const ev of full()) if ('text' in ev) expect(pub).not.toContain(ev.text)
  })

  it('applies a retried event once and refuses out-of-order or invalid events', () => {
    const s0 = start(G, 1)
    const a = apply(G, s0, { id: 'x', type: 'ask' })
    const b = apply(G, a.session, { id: 'x', type: 'ask' })
    expect(b.session).toBe(a.session)
    expect(apply(G, s0, { id: 'y', type: 'evidence', text: 'too early' }).ok).toBe(false)
    const bad = replay(G, 1, [...full().slice(0, 6), { id: 'r', type: 'reservation', reservations: 'none', referent: { id: 'not_capable', status: 'proposed' } }])
    expect(bad.ok).toBe(false)
    const ended = replay(G, 1, full())
    expect(apply(G, ended.session, { id: 'z', type: 'stop' }).ok).toBe(false)
  })

  it('tags every step with a real move and operation from the move library', () => {
    const moves = new Set(MOVES.map((m) => m.key))
    const ops = new Set(OPERATIONS.map((o) => o.key))
    for (const step of STEPS) {
      expect(moves.has(G.tags[step].move), step).toBe(true)
      expect(ops.has(G.tags[step].operation), step).toBe(true)
    }
  })
})
