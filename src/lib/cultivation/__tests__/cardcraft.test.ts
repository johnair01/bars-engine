/**
 * Cultivation Cardcraft 001 (store record cultivation-cardcraft-art-direction-001): exact feelings, the v1 to v2 save
 * migration, Q3 domains, Q5 per feeling, Q6 reservations, mixed reports, editable BAR, the Renew Vitality fixture.
 */
import { describe, expect, it } from 'vitest'

import * as C0 from '../../../../public/foundry/cultivation/core.js'
import * as F0 from '../../../../public/foundry/cultivation/feelings.js'
import * as R0 from '../../../../public/foundry/cultivation/registry.js'
import moveTable from '../../quest-grammar/move-table.json'
import contractJson from '../contract/bar-cultivation.json'
const C: any = C0
const F: any = F0
const R: any = R0

const ME = 'fixture-player'
let n = 0
const k = () => `cc${++n}`
function ok(r: any) { expect(r.ok, r.why).toBe(true); return r }
function creation(title = 'An evening where neighbours ask for help') {
  let s = C.newStore({ ownerId: ME, moveTable })
  const r = ok(C.createCreation(s, ME, { title }, k())); s = r.store
  return { s, id: r.id as string }
}

describe('exact feeling vocabulary', () => {
  it('every chip word is an alias the contract holds, on the element the contract names', () => {
    for (const f of F.FEELINGS) {
      const el = contractJson.elements.find((e: any) => e.element === f.element) as any
      expect(el[f.state].aliases, `${f.id} ${f.state}`).toContain(f.word)
    }
  })
  it('shows the dissatisfied words the playtest record names: craving, mania, apathy, boredom, frustration, hatred, depression, despair, worry, anxiety, panic', () => {
    const words = F.FEELINGS.filter((f: any) => f.state === 'dissatisfied').map((f: any) => f.word)
    for (const w of ['craving', 'mania', 'apathy', 'boredom', 'frustration', 'hatred', 'depression', 'despair', 'worry', 'anxiety', 'panic']) expect(words).toContain(w)
  })
  it('names Metal\'s satisfaction Excitement as the contract does, with Wonder kept as a word', () => {
    expect(F.FAMILY.metal.satisfied).toBe('Excitement')
    expect(F.feelingOf('metal:wonder', 'satisfied').element).toBe('metal')
  })
  it('each family\'s asks are the contract\'s, which the contract marks agent-draft', () => {
    for (const e of contractJson.elements as any[]) {
      expect(F.FAMILY[e.element].askDis).toBe(e.logic.ask_dissatisfied.text)
      expect(e.logic.ask_dissatisfied.source).toBe('agent-draft')
    }
  })
})

describe('exact feelings through the core', () => {
  it('keeps two feelings of one element apart and resolves moves from their element', () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q2', ['wood:delighted'], k())).store
    s = ok(C.answer(s, ME, id, 'q4', ['metal:anxiety', 'metal:overwhelmed', 'water:isolated'], k())).store
    expect(s.creations[id].answers.q4).toEqual(['metal:anxiety', 'metal:overwhelmed', 'water:isolated'])
    expect(C.availableMoves(s, id).map((m: any) => m.id)).toEqual(['water_wood', 'metal_wood'])
  })
  it('refuses a dissatisfied word as a wanted feeling and an unknown word', () => {
    const { s, id } = creation()
    expect(C.answer(s, ME, id, 'q2', ['metal:anxiety'], k()).ok).toBe(false)
    expect(C.answer(s, ME, id, 'q4', ['metal:grumpy'], k()).ok).toBe(false)
  })
  it('asks Q5 once per exact feeling, and refuses a feeling not chosen', () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q4', ['metal:anxiety', 'metal:overwhelmed'], k())).store
    s = ok(C.answer(s, ME, id, 'q5', { 'dissatisfied:metal:anxiety': 'the door', 'dissatisfied:metal:overwhelmed': 'the list' }, k())).store
    expect(Object.keys(s.creations[id].answers.q5)).toHaveLength(2)
    expect(C.answer(s, ME, id, 'q5', { 'dissatisfied:fire:stuck': 'x' }, k()).ok).toBe(false)
  })
  it('Q3 holds a confirmed primary Allyship domain and support; Q6 takes reservations or none', () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q3', { primaryDomain: 'DIRECT_ACTION', supportDomains: ['RAISE_AWARENESS', 'GATHERING_RESOURCES'] }, k())).store
    expect(s.creations[id].answers.q3).toMatchObject({ primaryDomain: 'DIRECT_ACTION', domainConfirmed: true })
    s = ok(C.answer(s, ME, id, 'q6', ['not_ready'], k())).store
    s = ok(C.answer(s, ME, id, 'q6', 'none', k())).store
    expect(s.creations[id].answers.q6).toBe('none')
  })
  it('a child creation inherits exact words, editable', () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q4', ['fire:stuck'], k())).store
    const c = ok(C.createCreation(s, ME, { title: 'Send the invitations', parentId: id }, k())); s = c.store
    expect(C.effectiveAnswers(s, c.id).q4).toMatchObject({ value: ['fire:stuck'], inherited: true })
  })
})

describe('a round with mixed feelings, the editable BAR and the Renew Vitality fixture', () => {
  const ready = () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q2', ['wood:delighted'], k())).store
    s = ok(C.answer(s, ME, id, 'q4', ['water:isolated', 'metal:overwhelmed'], k())).store
    const r = ok(C.startRound(s, ME, id, 'water_wood', 'exp:renew-vitality', k()))
    return { s: r.store, id, rd: r.roundId as string, prompt: r.prompt }
  }
  it('Renew Vitality asks the record\'s golden prompt as an experimental fixture', () => {
    const { prompt, s, id } = ready()
    expect(prompt).toBe('What about what you care about delights you?')
    expect(s.creations[id].rounds[0]).toMatchObject({ canonical: false, fixture: true })
    expect(R.practiceFor('exp:renew-vitality').fallback).toBe('canon:water_wood')
  })
  it('keeps exact mixed feelings on the round and the BAR; the public view shows elements only', () => {
    let { s, id, rd } = ready()
    s = ok(C.report(s, ME, id, rd, { observation: 'lighter, still a lot', satisfied: ['wood:delighted'], dissatisfied: ['metal:overwhelmed'], outcome: 'shift_confirmed' }, k())).store
    const r = ok(C.saveBar(s, ME, id, rd, { confirm: true, text: 'Lighter. Still a lot. Worth it.' }, k())); s = r.store
    const bar = s.bars[r.barId]
    expect(bar.text).toBe('Lighter. Still a lot. Worth it.')
    expect(bar.feelings).toEqual({ satisfied: ['wood:delighted'], dissatisfied: ['metal:overwhelmed'] })
    expect(r.mint).toMatchObject({ simulated: true, wallet: null, barId: r.barId })
    const pub = JSON.stringify(C.publicView(s))
    expect(pub).not.toMatch(/overwhelmed|delighted|Worth it|still a lot/)
    expect(C.publicView(s).creations[0].current).toEqual(['water', 'metal'])
  })
  it('an empty edit keeps the observation; a replayed save adds no BAR and no coin', () => {
    let { s, id, rd } = ready()
    s = ok(C.report(s, ME, id, rd, { observation: 'lighter', satisfied: [], dissatisfied: [], outcome: 'shift_confirmed' }, k())).store
    const key = k()
    const a = ok(C.saveBar(s, ME, id, rd, { confirm: true, text: '   ' }, key)); s = a.store
    const b = ok(C.saveBar(s, ME, id, rd, { confirm: true }, key))
    expect(b.duplicate).toBe(true)
    expect(s.bars[a.barId].text).toBe('lighter'); expect(s.mints).toHaveLength(1)
  })
  it('a decline keeps no feelings and no words', () => {
    let { s, id, rd } = ready()
    s = ok(C.report(s, ME, id, rd, { observation: 'x', satisfied: ['wood:delighted'], dissatisfied: [], outcome: 'declined' }, k())).store
    expect(s.creations[id].rounds[0]).toMatchObject({ observation: '', feelings: { satisfied: [], dissatisfied: [] } })
  })
})

describe('save migration v1 to v2', () => {
  // A v1 save as Promotion 001 wrote it: bare elements in q2/q4 and in round states.
  const v1 = () => {
    let { s, id } = creation()
    s = ok(C.answer(s, ME, id, 'q2', ['wood'], k())).store
    s = ok(C.answer(s, ME, id, 'q4', ['metal', 'fire'], k())).store
    const r = ok(C.startRound(s, ME, id, 'metal_wood', 'canon:metal_wood', k())); s = r.store
    s = ok(C.report(s, ME, id, r.roundId, { observation: 'a bit', satisfied: ['wood'], dissatisfied: ['metal'], outcome: 'partial' }, k())).store
    const old = JSON.parse(C.save(s)); old.v = 1; old.version = '0.1.0-promotion-001'
    for (const c of Object.values<any>(old.creations)) for (const rd of c.rounds) delete rd.feelings
    return { text: JSON.stringify(old), id }
  }
  it('loads a v1 save, loses nothing and resolves the same moves', () => {
    const { text, id } = v1()
    const s = C.load(text, ME)
    expect(s.v).toBe(3); expect(s.migratedFrom).toMatchObject({ v: 1, version: '0.1.0-promotion-001' })
    expect(s.creations[id].answers.q4).toEqual(['metal', 'fire'])
    expect(s.creations[id].rounds[0].feelings).toEqual({ satisfied: ['wood'], dissatisfied: ['metal'] })
    expect(C.availableMoves(s, id).map((m: any) => m.id)).toEqual(C.availableMoves(JSON.parse(text), id).map((m: any) => m.id))
  })
  it('shows a v1 pick with the label the v1 card showed, marked as an older save, never a guessed word', () => {
    expect(F.feelingOf('fire', 'dissatisfied')).toMatchObject({ label: 'Anger', legacy: true, word: null })
    expect(F.feelingOf('metal', 'satisfied')).toMatchObject({ label: 'Wonder', legacy: true })
  })
  it('still refuses someone else\'s save and an unknown version', () => {
    const { text } = v1()
    expect(() => C.load(text, 'someone-else')).toThrow()
    expect(() => C.load(JSON.stringify({ ...JSON.parse(text), v: 9 }), ME)).toThrow()
  })
})
