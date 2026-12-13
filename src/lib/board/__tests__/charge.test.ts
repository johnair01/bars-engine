import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { chargeErrors, chargeOf, chargeValueOf, elementOf, inheritsOf, isBar, mintsVibeulon, simulateCharge, vibeulonsOf, type Charge } from '../charge'
import { proposeCharges } from '../charge-db'
import { edgesOfRecord } from '../edges'
import { recordErrors } from '../records'

const AT = '2026-12-12T23:50:00.000Z'
const fire = {
  kind: 'research', path: 'council/research/spiritbar-fire.md', title: 'Spirit aesthetic BAR — fire', status: 'candidate',
  body: JSON.stringify({
    inherits: ['spirit-aesthetic-bar-extraction-001', 'aesthetic-bar-ontology-001', 'character-aesthetic-bar-foundry-001-v0-3'],
    facet: 'elemental expression', observation: 'Orange-red curling flame forms on badger back.',
    evidence: { sourceSha: '46727d97cc39bdde2296f103c408e10013d60806ff6dc4121fb7fef47f7c8b0e' },
    relations: [{ type: 'inherited-from', target: 'spirit-aesthetic-bar-extraction-001', status: 'candidate' }],
  }),
}
const ontology = {
  kind: 'research', path: 'council/research/aesthetic-bar-ontology-001.md', title: 'Aesthetic BARs — composition, density and composting',
  body: 'Owner ruling, Dec 4 2026. Inherit shared-bar-cultivation-contract-v0-1 and design-bible-inheritance-contract-v0-1. Owner-confirmed direction: aesthetic knowledge is BAR-shaped across surfaces.',
}
const player: Charge = {
  vector: 'anger:dissatisfied->anger:satisfied', source: 'reported', reporter: { kind: 'player', id: 'p1' }, at: AT,
  shift: { dissatisfaction: [7, 3] },
}

describe('a charge in provenance', () => {
  it('accepts a player report and a simulated agent vector', () => {
    expect(chargeErrors(player)).toEqual([])
    expect(chargeErrors(simulateCharge('spiritbar-fire', fire, { agent: 'reader', at: AT }))).toEqual([])
  })
  it('refuses a bad vector, a simulation by a player and a felt shift reported by an agent', () => {
    expect(chargeErrors({ ...player, vector: 'fire:hot' }).join()).toMatch(/vector/)
    expect(chargeErrors({ ...player, source: 'simulated', basis: 'x' }).join()).toMatch(/only an agent simulates/)
    expect(chargeErrors({ ...player, reporter: { kind: 'agent', id: 'a' } }).join()).toMatch(/no soma/)
  })
  it('makes a record a BAR only once its provenance holds a valid charge', () => {
    expect(isBar(fire)).toBe(false)
    expect(isBar({ ...fire, provenance: { charge: player } })).toBe(true)
    expect(isBar({ ...fire, provenance: { charge: { vector: 'nope' } } })).toBe(false)
    expect(chargeOf({ ...fire, provenance: 'a string provenance' })).toBeNull()
  })
  it('refuses a record write that carries a malformed charge', () => {
    expect(recordErrors({ ...fire, provenance: { charge: player } })).toEqual([])
    expect(recordErrors({ ...fire, provenance: { charge: { vector: 'nope' } } }).join()).toMatch(/provenance.charge/)
  })
})

describe('what mints a vibeulon and what gives it value', () => {
  it('mints for a player when dissatisfaction drops by more than 2 or satisfaction rises', () => {
    expect(mintsVibeulon(player)).toBe(true)
    expect(mintsVibeulon({ ...player, shift: { dissatisfaction: [5, 3] } })).toBe(false)
    expect(mintsVibeulon({ ...player, shift: { dissatisfaction: [3, 7] } })).toBe(false)
    expect(mintsVibeulon({ ...player, shift: { satisfaction: [4, 5] } })).toBe(true)
    expect(chargeValueOf(player)).toBe('player-shift')
  })
  it('never mints from an agent: its vector and throughput give no value without a human\'s satisfaction', () => {
    const sim = simulateCharge('spiritbar-fire', fire, { agent: 'reader', at: AT, throughput: 'read 1 record' })
    expect(mintsVibeulon(sim)).toBe(false)
    expect(chargeValueOf(sim)).toBeNull()
    expect(chargeValueOf({ ...sim, value: { satisfaction: 9, by: 'wendell', at: AT } })).toBe('human-satisfaction')
  })
  it('reads vibeulons unvested unless marked vested', () => {
    expect(vibeulonsOf({ provenance: { vibeulons: [{ id: 'v1' }, { id: 'v2', vested: true, bought: 'ticket:t1' }, { nope: 1 }] } }))
      .toEqual([{ id: 'v1', vested: false }, { id: 'v2', vested: true, bought: 'ticket:t1' }])
  })
})

describe('a simulated vector', () => {
  it('takes its channel from the element the title names', () => {
    expect(elementOf(fire)).toBe('fire')
    const c = simulateCharge('spiritbar-fire', fire, { agent: 'reader', at: AT })
    expect(c.vector).toMatch(/^anger:\w+->anger:\w+$/)
    expect(c.basis).toMatch(/element fire/)
  })
  it('falls back to the research type when no element is named', () => {
    const c = simulateCharge('aesthetic-bar-ontology-001', ontology, { agent: 'reader', at: AT })
    expect(c.source).toBe('simulated')
    expect(c.basis).toMatch(/type insight/)
  })
})

describe('lineage a record writes', () => {
  it('reads inherits from a JSON body, its relations and prose', () => {
    expect(inheritsOf('spiritbar-fire', fire)).toEqual(['spirit-aesthetic-bar-extraction-001', 'aesthetic-bar-ontology-001', 'character-aesthetic-bar-foundry-001-v0-3'])
    expect(inheritsOf('aesthetic-bar-ontology-001', ontology)).toEqual(['shared-bar-cultivation-contract-v0-1', 'design-bible-inheritance-contract-v0-1'])
    expect(inheritsOf('x-1', { inherits: 'a-1, x-1', provenance: { inherits: ['b-2'] } })).toEqual(['a-1', 'b-2'])
  })
  it('turns inherits and vibeulons into graph links', () => {
    const es = edgesOfRecord('spiritbar-fire', { ...fire, provenance: { charge: player, vibeulons: [{ id: 'spiritbar-fire-v1', bought: 'ticket:t9' }] } })
    expect(es).toContainEqual({ from: 'record:spiritbar-fire', to: 'record:aesthetic-bar-ontology-001', kind: 'inherits' })
    expect(es).toContainEqual({ from: 'vibeulon:spiritbar-fire-v1', to: 'record:spiritbar-fire', kind: 'minted_by' })
    expect(es).toContainEqual({ from: 'vibeulon:spiritbar-fire-v1', to: 'ticket:t9', kind: 'bought' })
  })
})

describe('the dry run', () => {
  it('proposes a simulated charge and an unvested vibeulon, links only records that exist, and writes nothing', () => {
    const r = proposeCharges('aesthetic-bar-ontology-001', [
      { docId: 'spiritbar-fire', data: fire }, { docId: 'aesthetic-bar-ontology-001', data: ontology },
    ], new Set(['aesthetic-bar-ontology-001', 'spirit-aesthetic-bar-extraction-001']), { agent: 'reader', at: AT })
    expect(r.proposals[0].docId).toBe('aesthetic-bar-ontology-001')
    expect(r.toCharge).toBe(2)
    const f = r.proposals.find(p => p.docId === 'spiritbar-fire')!
    expect(f.vibeulon).toEqual({ id: 'spiritbar-fire-v1', vested: false })
    expect(f.inherits).toEqual(['spirit-aesthetic-bar-extraction-001', 'aesthetic-bar-ontology-001'])
    expect(f.missing).toEqual(['character-aesthetic-bar-foundry-001-v0-3'])
  })
})
