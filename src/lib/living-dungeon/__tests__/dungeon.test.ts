import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ShadowEvent } from '@/lib/shadow-alchemy/types'
import { GATEKEEPER_DUNGEON_001 as D } from '../fixtures/gatekeeper-dungeon-001'
import { layout } from '../layout'
import { apply, nextInputs, publicView, replay, start } from '../session'
import type { DungeonEvent, Verb } from '../types'

/** The Step 0 golden audience, wrapped as dungeon events. */
const audience = (outcome: 'shift_confirmed' | 'partial' | 'no_shift' = 'shift_confirmed'): DungeonEvent[] =>
  ([
    { id: 'a1', type: 'ask' },
    { id: 'a2', type: 'permission', granted: true },
    { id: 'a3', type: 'function', text: 'Keeps the gate shut so nobody is let down.' },
    { id: 'a4', type: 'desire', text: 'To rest and see the garden.' },
    { id: 'a5', type: 'ecology', element: 'metal', state: 'dissatisfied' },
    { id: 'a6', type: 'compassion', lineId: 'intervene-share' },
    { id: 'a7', type: 'reservation', reservations: ['not_capable'], referent: { id: 'not_capable', status: 'confirmed' } },
    { id: 'a8', type: 'evidence', text: 'Last week the ally held it and nothing broke.' },
    { id: 'a9', type: 'choose_quest', questId: 'hand-the-gate' },
    { id: 'a10', type: 'enact', done: true },
    { id: 'a11', type: 'return', outcome },
    { id: 'a12', type: 'harvest', confirmBar: false },
  ] as ShadowEvent[]).map((event, i) => ({ id: `d-aud-${i + 1}`, type: 'audience_event', event }))

const cultivating = (): DungeonEvent[] => [
  { id: 'd1', type: 'use', op: 'strike' },
  { id: 'd2', type: 'resolve', result: 'subdued' },
  { id: 'd3', type: 'take_drop' },
  { id: 'd4', type: 'use', op: 'evade' },
  { id: 'd5', type: 'resolve', result: 'subdued' },
  { id: 'd6', type: 'take_drop' },
  { id: 'd7', type: 'resolve', result: 'subdued' },
  { id: 'd8', type: 'audience', choice: 'open' },
  ...audience(),
  { id: 'd9', type: 'join', choice: 'ask' },
]

const combatOnly: DungeonEvent[] = [
  { id: 'c1', type: 'resolve', result: 'subdued' },
  { id: 'c2', type: 'take_drop' },
  { id: 'c3', type: 'resolve', result: 'subdued' },
  { id: 'c4', type: 'leave_drop' },
  { id: 'c5', type: 'resolve', result: 'subdued' },
  { id: 'c6', type: 'audience', choice: 'skip' },
]

const fictionOnly: DungeonEvent[] = [
  { id: 'f1', type: 'resolve', result: 'fled' },
  { id: 'f2', type: 'resolve', result: 'fled' },
  { id: 'f3', type: 'resolve', result: 'fled' },
]

const done = (events: DungeonEvent[], seed = 1, inputs = undefined as Parameters<typeof replay>[3]) => {
  const r = replay(D, seed, events, inputs)
  if (!r.ok) throw new Error(r.refusal)
  return r.session
}

const keysOf = (v: unknown, out: string[] = []): string[] => {
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysOf(x, out) }
  return out
}

describe('Living Dungeon Step 1 (spec-stage1-dungeon-run.md)', () => {
  it('1. golden cultivating run: subdue three, open the audience, ask the owner to join', () => {
    const s = done(cultivating())
    expect(s.ended).toBe('complete')
    expect(s.audience?.ended).toBe('complete')
    expect(s.joined).toBe(true)
    expect(s.satchel).toHaveLength(2)
    expect(JSON.stringify(publicView(s))).toMatchSnapshot()
  })

  it('2. combat-only and fiction-only runs both end complete with no audience', () => {
    for (const events of [combatOnly, fictionOnly]) {
      const s = done(events)
      expect(s.ended).toBe('complete')
      expect(s.audience).toBeNull()
      expect(s.joined).toBe(false)
    }
    expect(done(fictionOnly).satchel).toHaveLength(0)
  })

  it('3. replay is byte-identical, and a retried event id changes nothing', () => {
    expect(JSON.stringify(done(cultivating()))).toBe(JSON.stringify(done(cultivating())))
    const once = done(combatOnly.slice(0, 2))
    const twice = apply(D, once, combatOnly[1])
    expect(twice.ok && twice.session).toBe(once)
  })

  it('4. stop from every point ends stopped, with nothing confirmed and nothing pending', () => {
    const all = cultivating()
    for (let k = 0; k < all.length; k++) {
      const s = done([...all.slice(0, k), { id: 'stop', type: 'stop' }])
      expect(s.ended).toBe('stopped')
      expect(s.pending).toBeNull()
      expect(s.satchel.every((b) => b.status === 'seed' && !b.minted)).toBe(true)
    }
  })

  it('5. after joining, the next run opens the gate and allows a summon; without joining it does not', () => {
    const first = done(cultivating())
    const inputs = nextInputs(D, first)
    expect(inputs).toEqual({ gateOpen: true, allyId: 'gatekeeper-001' })
    expect(layout(D, inputs)[0]).not.toEqual(layout(D, { gateOpen: false, allyId: null })[0])
    expect(layout(D, inputs).slice(1)).toEqual(layout(D, { gateOpen: false, allyId: null }).slice(1))

    const second = done(
      [
        { id: 's1', type: 'summon' },
        { id: 's2', type: 'use', op: 'guard' },
        { id: 's3', type: 'use', op: 'interrupt' },
        { id: 's4', type: 'resolve', result: 'subdued' },
        { id: 's5', type: 'leave_drop' },
      ],
      1,
      inputs,
    )
    expect(second.log[0]).toMatchObject({ ops: ['guard', 'interrupt'], ally: true })
    expect(second.summon).toBeNull() // bounded: gone after one chamber

    const noAlly = replay(D, 1, [{ id: 's1', type: 'summon' }], nextInputs(D, done(combatOnly)))
    expect(noAlly.ok).toBe(false)
    const noGuard = replay(D, 1, [{ id: 'g1', type: 'use', op: 'guard' }])
    expect(noGuard.ok).toBe(false)
  })

  it('6. no developmental reading: no key names altitude, level, stage or integration', () => {
    const s = done(cultivating())
    const keys = keysOf({ s, view: publicView(s), next: nextInputs(D, s) })
    expect(keys.filter((k) => /altitude|level|stage|integrat/i.test(k))).toEqual([])
  })

  it('7. drops are private unminted seeds, and the module imports no economy, action or database code', () => {
    for (const b of done(cultivating()).satchel) {
      expect(b).toMatchObject({ status: 'seed', visibility: 'private', minted: false })
      expect(b.strandMetadata.strand).toBe('living-dungeon')
    }
    const dir = join(__dirname, '..')
    const files = [...readdirSync(dir).filter((f) => f.endsWith('.ts')), ...readdirSync(join(dir, 'fixtures')).map((f) => `fixtures/${f}`)]
    for (const f of files) {
      const imports = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => /^\s*import\b/.test(l))
      expect(imports.filter((l) => /@\/lib\/db|lib\/economy|@\/actions|create-bar/.test(l))).toEqual([])
    }
  })

  it('8. metabolize names an existing path for six verbs and refuses transmit', () => {
    const s = done(combatOnly)
    const bar = s.satchel[0]
    const verbs: Verb[] = ['keep', 'work', 'plant', 'equip', 'compose_quest', 'install']
    const after = done([...combatOnly, ...verbs.map((verb, i): DungeonEvent => ({ id: `m${i}`, type: 'metabolize', barId: bar.id, verb }))])
    expect(after.routes.map((r) => r.path)).toEqual([
      'src/actions/ontology-claim.ts#keepOntologyClaims',
      'src/actions/dojo-practice.ts#startPractice',
      'src/lib/between/farm.ts#plant',
      'src/actions/hand.ts#addBarToHand',
      'src/actions/bars.ts#growQuestFromBar',
      'src/actions/bars.ts#growArtifactFromBar',
    ])
    expect(replay(D, 1, [...combatOnly, { id: 't', type: 'metabolize', barId: bar.id, verb: 'transmit' }]).ok).toBe(false)
  })

  it('9. a declined audience ends the run complete with no joining; words on screen avoid the research term', () => {
    const declined = done([
      ...fictionOnly.slice(0, 2),
      { id: 'b1', type: 'resolve', result: 'subdued' },
      { id: 'b2', type: 'audience', choice: 'open' },
      { id: 'b3', type: 'audience_event', event: { id: 'x1', type: 'ask' } },
      { id: 'b4', type: 'audience_event', event: { id: 'x2', type: 'permission', granted: false } },
    ])
    expect(declined.ended).toBe('complete')
    expect(declined.joined).toBe(false)
    expect(JSON.stringify(D)).not.toMatch(/psychofauna/i)
    expect(start(D, 1).chambers.every((c) => c.door === 'shut')).toBe(true)
  })
})
