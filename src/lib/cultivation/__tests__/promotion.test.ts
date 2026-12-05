import { describe, expect, it } from 'vitest'

import * as C0 from '../../../../public/foundry/cultivation/core.js'
import * as R0 from '../../../../public/foundry/cultivation/registry.js'
import * as L0 from '../../../../public/foundry/first-tree/ledger.js'
import moveTable from '../../quest-grammar/move-table.json'
import contractJson from '../contract/bar-cultivation.json'
import { applicableMoves, practicePrompt, MOVES } from '../contract'
// The browser modules are plain JS; treat them as untyped here.
const C: any = C0
const R: any = R0
const L: any = L0

const ME = 'fixture-player'
const fresh = () => C.newStore({ ownerId: ME, moveTable })
let n = 0
const k = () => `k${++n}`
/** Run a call and require it to succeed; returns the whole result. */
function ok(r: any) { expect(r.ok, r.why).toBe(true); return r }

/** Parent creation with q2 (Wood, Earth wanted) and q4 (Metal fear, Fire frustration felt). */
function parentWithFeelings() {
  let s = fresh()
  const p = ok(C.createCreation(s, ME, { title: 'Share my creation with the circle' }, k())); s = p.store
  s = ok(C.answer(s, ME, p.id, 'q2', ['wood', 'earth'], k())).store
  s = ok(C.answer(s, ME, p.id, 'q4', ['metal', 'fire'], k())).store
  return { s, p: p.id }
}

describe('shared cultivation core: structure and parity with the contract', () => {
  it('lists the same 15 canonical moves and the same practice prompts as the contract', () => {
    const canon = R.PRACTICES.filter((p: any) => p.canonical)
    expect(canon).toHaveLength(15)
    for (const p of canon) expect(p.prompt).toBe(practicePrompt(p.move))
    expect(canon.map((p: any) => p.move).sort()).toEqual(MOVES.map((m) => m.id).sort())
  })
  it('keeps the element logics pinned to bar-cultivation.json', () => {
    for (const e of contractJson.elements) {
      expect(R.LOGIC[e.element].object).toBe(e.logic.phrase_object)
      expect(R.LOGIC[e.element].relation).toBe(e.logic.phrase_relation)
      expect(R.LOGIC[e.element].ask).toBe(e.logic.ask_satisfied.text)
    }
  })
  it('resolves available moves exactly as the contract resolver does', () => {
    const { s, p } = parentWithFeelings()
    const mine = C.availableMoves(s, p).map((m: any) => m.id)
    const theirs = applicableMoves({ current: ['metal', 'fire'], desired: ['wood', 'earth'] }).map((m) => m.id)
    expect(mine).toEqual(theirs)
    expect(mine).toContain('metal_wood')
    expect(mine).toContain('fire_earth')
  })
})

describe('experimental practices', () => {
  it('registers Activate Hope and Integrate Gains as experimental fixtures, not canon', () => {
    for (const id of ['exp:activate-hope', 'exp:integrate-gains']) {
      const p = R.practiceFor(id)
      expect(p.canonical).toBe(false); expect(p.fixture).toBe(true); expect(p.available).toBe(true); expect(p.fallback).toMatch(/^canon:/)
    }
    expect(R.practiceFor('exp:activate-hope').move).toBe('metal_wood')
    expect(R.practiceFor('exp:integrate-gains').move).toBe('fire_earth')
  })
  it('Renew Vitality is the recovered golden fixture (Water to Wood), experimental, and refused on any other move', () => {
    // Cardcraft 001 recovered it from record shared-bar-cultivation-contract-v0-1; Promotion 001 had it unavailable.
    const { s, p } = parentWithFeelings()
    const r = C.startRound(s, ME, p, 'metal_wood', 'exp:renew-vitality', k())
    expect(r.ok).toBe(false); expect(r.why).toMatch(/No such practice for that move/)
    const rv = R.practiceFor('exp:renew-vitality')
    expect(rv.move).toBe('water_wood'); expect(rv.canonical).toBe(false); expect(rv.prompt).toBe(contractJson.practice_prompt.record_example.text)
  })
})

describe('Promotion 001 acceptance story', () => {
  it('parent, child action, two cultivation rounds, mixed states, two BARs, two simulated coins, parent open, reload, replay', () => {
    let { s, p } = parentWithFeelings()
    // a child creation inherits the parent's feelings as editable defaults
    const c = ok(C.createCreation(s, ME, { title: 'Send the invitation', parentId: p }, k())); s = c.store
    const eff = C.effectiveAnswers(s, c.id)
    expect(eff.q4.inherited).toBe(true)
    expect(C.availableMoves(s, c.id).length).toBeGreaterThan(0)
    // two rounds, Hope then Integrate Gains, with mixed observed states
    const r1 = ok(C.startRound(s, ME, c.id, 'metal_wood', 'exp:activate-hope', k())); s = r1.store
    expect(r1.practice.experimental).toBe(true)
    s = ok(C.report(s, ME, c.id, r1.roundId, { observation: 'Delight, with the worry still in my chest', satisfied: ['wood'], dissatisfied: ['metal'], outcome: 'shift_confirmed' }, k())).store
    const b1 = ok(C.saveBar(s, ME, c.id, r1.roundId, { confirm: true }, k())); s = b1.store
    const r2 = ok(C.startRound(s, ME, c.id, 'fire_earth', 'exp:integrate-gains', k())); s = r2.store
    s = ok(C.report(s, ME, c.id, r2.roundId, { observation: 'Peace, next to the frustration', satisfied: ['earth'], dissatisfied: ['fire'], outcome: 'shift_confirmed' }, k())).store
    const b2 = ok(C.saveBar(s, ME, c.id, r2.roundId, { confirm: true }, k())); s = b2.store
    expect(b1.barId).not.toBe(b2.barId)
    expect(s.mints).toHaveLength(2)
    expect(s.mints.every((m: any) => m.simulated && m.wallet === null && m.barId)).toBe(true)
    // the parent is still open, and insight alone closes nothing
    expect(s.creations[p].status).toBe('open'); expect(s.creations[c.id].status).toBe('open')
    expect(C.closeCreation(s, ME, p, { confirm: true }, k()).ok).toBe(false)
    expect(C.evidenceFor(s, c.id)).toBeNull()
    // reload and resume
    const again = C.load(C.save(s), ME)
    expect(C.publicView(again)).toEqual(C.publicView(s))
    expect(C.availableMoves(again, c.id).map((m: any) => m.id)).toEqual(C.availableMoves(s, c.id).map((m: any) => m.id))
  })

  it('a replayed save changes nothing: no second BAR, no second coin', () => {
    let { s, p } = parentWithFeelings()
    const r = ok(C.startRound(s, ME, p, 'metal_wood', 'exp:activate-hope', k())); s = r.store
    s = ok(C.report(s, ME, p, r.roundId, { observation: 'Delight and worry', outcome: 'shift_confirmed' }, k())).store
    const key = k()
    s = ok(C.saveBar(s, ME, p, r.roundId, { confirm: true }, key)).store
    const dup = ok(C.saveBar(s, ME, p, r.roundId, { confirm: true }, key))
    expect(dup.duplicate).toBe(true); expect(dup.store).toBe(s)
    // a fresh key for the same round is refused, not doubled
    expect(C.saveBar(s, ME, p, r.roundId, { confirm: true }, k()).ok).toBe(false)
    expect(Object.keys(s.bars)).toHaveLength(1); expect(s.mints).toHaveLength(1)
  })
})

describe('no shift, decline, consent', () => {
  function reported(outcome: string, observation = 'Nothing moved, and that is where I am') {
    let { s, p } = parentWithFeelings()
    const r = ok(C.startRound(s, ME, p, 'metal_wood', 'exp:activate-hope', k())); s = r.store
    s = ok(C.report(s, ME, p, r.roundId, { observation, outcome }, k())).store
    return { s, p, rid: r.roundId }
  }
  it('no shift and partial are valid and mint nothing, even when the BAR is saved', () => {
    for (const o of ['no_shift', 'partial']) {
      const { s, p, rid } = reported(o)
      const sv = ok(C.saveBar(s, ME, p, rid, { confirm: true }, k()))
      expect(sv.store.mints).toHaveLength(0)
    }
  })
  it('decline is valid, keeps no words and cannot be saved', () => {
    const { s, p, rid } = reported('declined', '')
    expect(s.creations[p].rounds[0].observation).toBe('')
    expect(C.saveBar(s, ME, p, rid, { confirm: true }, k()).ok).toBe(false)
  })
  it('never saves a BAR or mints without an explicit yes', () => {
    const { s, p, rid } = reported('shift_confirmed', 'Something moved')
    expect(C.saveBar(s, ME, p, rid, {}, k()).ok).toBe(false)
    expect(C.saveBar(s, ME, p, rid, { confirm: 'yes' }, k()).ok).toBe(false)
    expect(s.mints).toHaveLength(0); expect(Object.keys(s.bars)).toHaveLength(0)
  })
  it('a canonical practice is never a fixture, so it never mints (simulated mints are for fixtures only)', () => {
    let { s, p } = parentWithFeelings()
    const r = ok(C.startRound(s, ME, p, 'metal_wood', 'canon:metal_wood', k())); s = r.store
    s = ok(C.report(s, ME, p, r.roundId, { observation: 'It moved', outcome: 'shift_confirmed' }, k())).store
    expect(ok(C.saveBar(s, ME, p, r.roundId, { confirm: true }, k())).store.mints).toHaveLength(0)
  })
})

describe('guards: owner, revision, move compatibility, privacy', () => {
  it('refuses the wrong owner on every mutation', () => {
    const { s, p } = parentWithFeelings()
    expect(C.createCreation(s, 'someone-else', { title: 'Mine now' }, k()).ok).toBe(false)
    expect(C.answer(s, 'someone-else', p, 'q1', 'x', k()).ok).toBe(false)
    expect(C.startRound(s, 'someone-else', p, 'metal_wood', null, k()).ok).toBe(false)
    expect(() => C.load(C.save(s), 'someone-else')).toThrow()
  })
  it('refuses a stale revision and accepts the current one', () => {
    const { s, p } = parentWithFeelings()
    const stale = C.answer(s, ME, p, 'q1', 'First', k(), s.rev)
    const next = ok(stale)
    const behind = C.answer(next.store, ME, p, 'q1', 'Second', k(), s.rev)
    expect(behind.ok).toBe(false); expect(behind.why).toMatch(/Stale/)
    expect(ok(C.answer(next.store, ME, p, 'q1', 'Second', k(), next.store.rev)).store.creations[p].answers.q1).toBe('Second')
  })
  it('refuses a move that does not fit the named feelings', () => {
    const { s, p } = parentWithFeelings()
    expect(C.startRound(s, ME, p, 'water_wood', null, k()).ok).toBe(false)
  })
  it('keeps one practice at a time and refuses a second start', () => {
    let { s, p } = parentWithFeelings()
    s = ok(C.startRound(s, ME, p, 'metal_wood', 'exp:activate-hope', k())).store
    expect(C.startRound(s, ME, p, 'fire_earth', 'exp:integrate-gains', k()).ok).toBe(false)
  })
  it('selective unpacking has no mandatory order and refuses unknown questions', () => {
    let s = fresh()
    const c = ok(C.createCreation(s, ME, { title: 'A small hall' }, k())); s = c.store
    s = ok(C.unpack(s, ME, c.id, ['q4', 'q2'], k())).store
    expect(s.creations[c.id].unpacked).toEqual(['q2', 'q4'])
    expect(C.unpack(s, ME, c.id, ['q9'], k()).ok).toBe(false)
    s = ok(C.answer(s, ME, c.id, 'q6', 'none', k())).store
    expect(s.creations[c.id].answers.q6).toBe('none')
  })
  it('q3 takes only the four Allyship domains, a confirmed primary, and optional support', () => {
    let s = fresh()
    const c = ok(C.createCreation(s, ME, { title: 'Training for mastery' }, k())); s = c.store
    expect(C.answer(s, ME, c.id, 'q3', { primaryDomain: 'LIFE_BALANCE' }, k()).ok).toBe(false)
    expect(C.answer(s, ME, c.id, 'q3', { primaryDomain: 'DIRECT_ACTION', supportDomains: ['DIRECT_ACTION'] }, k()).ok).toBe(false)
    s = ok(C.answer(s, ME, c.id, 'q3', { primaryDomain: 'DIRECT_ACTION', supportDomains: ['RAISE_AWARENESS', 'GATHERING_RESOURCES'] }, k())).store
    expect(s.creations[c.id].answers.q3.domainConfirmed).toBe(true)
    // optional: no support, no confirmed domain, only a few words
    const d = ok(C.answer(s, ME, c.id, 'q3', { text: 'Tired, between things' }, k()))
    expect(d.store.creations[c.id].answers.q3.domainConfirmed).toBe(false)
  })
  it('the public view carries ids, feelings and outcomes but never the player\'s words', () => {
    let { s, p } = parentWithFeelings()
    s = ok(C.answer(s, ME, p, 'q1', 'SECRET-WORDS-ONE', k())).store
    const r = ok(C.startRound(s, ME, p, 'metal_wood', 'exp:activate-hope', k())); s = r.store
    s = ok(C.report(s, ME, p, r.roundId, { observation: 'SECRET-WORDS-TWO', outcome: 'shift_confirmed' }, k())).store
    s = ok(C.saveBar(s, ME, p, r.roundId, { confirm: true }, k())).store
    const text = JSON.stringify(C.publicView(s))
    expect(text).not.toMatch(/SECRET/)
    expect(s.creations[p].visibility).toBe('private')
    expect(Object.values(s.bars).every((b: any) => b.visibility === 'private')).toBe(true)
  })
})

describe('First Tree adapter: action certification stays separate from insight', () => {
  const ft = () => L.newWorld({ ownerId: ME, intention: 'A hall where friends can rest after the long walk' })
  function cultivatedStore() {
    let { s, p } = parentWithFeelings()
    const r = ok(C.startRound(s, ME, p, 'metal_wood', 'exp:activate-hope', k())); s = r.store
    s = ok(C.report(s, ME, p, r.roundId, { observation: 'Delight and worry', outcome: 'shift_confirmed' }, k())).store
    s = ok(C.saveBar(s, ME, p, r.roundId, { confirm: true }, k())).store
    return { s, p }
  }
  it('emotional insight alone gives the tree no evidence and no axe capacity', () => {
    const { s, p } = cultivatedStore()
    expect(C.evidenceFor(s, p)).toBeNull()
    expect(L.cultivate(ft(), ME, 'tree-1', C.evidenceFor(s, p) || {}, k()).ok).toBe(false)
  })
  it('an explicitly certified action yields real evidence ids and the existing ledger earns capacity from them', () => {
    let { s, p } = cultivatedStore()
    expect(C.certifyAction(s, ME, p, { actionRef: 'Sent the invitation', confirm: false }, k()).ok).toBe(false)
    s = ok(C.certifyAction(s, ME, p, { actionRef: 'Sent the invitation', confirm: true }, k())).store
    const ev = C.evidenceFor(s, p)
    expect(ev.barId).toMatch(/^bar-/); expect(ev.eaId).toMatch(/^exp:activate-hope:/); expect(ev.moveId).toBe('metal_wood')
    const r = L.cultivate(ft(), ME, 'tree-1', ev, k())
    expect(r.ok).toBe(true); expect(r.mint).toBe(0)
    expect(r.state.trees['tree-1'].evidenceIds).toEqual([ev.moveId, ev.eaId, ev.barId])
    expect(JSON.stringify(ev)).not.toMatch(/Delight/)
  })
  it('material conservation holds after a harvest from certified evidence', () => {
    let { s, p } = cultivatedStore()
    s = ok(C.certifyAction(s, ME, p, { actionRef: 'Sent the invitation', confirm: true }, k())).store
    let w = L.cultivate(ft(), ME, 'tree-1', C.evidenceFor(s, p), k()).state
    w = L.harvest(w, ME, 'tree-1', k()).state
    expect(L.audit(w)).toEqual([])
    expect(L.lineage(w)).toEqual([])
  })
  it('the original First Tree baseline still accepts its old fixture ids unchanged', () => {
    const w = L.newWorld({ intention: 'A hall where friends can rest after the long walk' })
    expect(L.cultivate(w, 'fixture-player', 'tree-1', { moveId: 'move-show-up', eaId: 'ea-fixture', barId: 'bar-fixture' }, 'k').ok).toBe(true)
  })
})

describe('second adapter: a different surface drives the same core to the same state', () => {
  it('a harness replaying the event list reaches an identical public view', () => {
    const run = (): any => {
      let s = fresh(); let n2 = 0; const key = () => `h${++n2}`
      const c = ok(C.createCreation(s, ME, { title: 'Share my creation with the circle' }, key())); s = c.store
      s = ok(C.answer(s, ME, c.id, 'q2', ['wood'], key())).store
      s = ok(C.answer(s, ME, c.id, 'q4', ['metal'], key())).store
      const r = ok(C.startRound(s, ME, c.id, 'metal_wood', 'exp:activate-hope', key())); s = r.store
      s = ok(C.report(s, ME, c.id, r.roundId, { observation: 'x y z', outcome: 'shift_confirmed' }, key())).store
      s = ok(C.saveBar(s, ME, c.id, r.roundId, { confirm: true }, key())).store
      return s
    }
    expect(C.publicView(run())).toEqual(C.publicView(run()))
    expect(C.save(run())).toBe(C.save(run()))
  })
})
