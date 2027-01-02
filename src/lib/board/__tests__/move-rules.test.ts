import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkMove, framesOf, KNOWN_DICE, moveKey, nextMove, parseMoveRecord, withReceipt, type MoveContext, type MoveRecord } from '../move-rules'
import { moveById } from '@/lib/cultivation/contract'
import { projectWorkFrame, readLedgerWitnesses, type LedgerWitness } from '../move-log'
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
      const verdict = parsed.ok ? checkMove(ledger, withReceipt(parsed.record, f.ctx ?? { actor: 'agent' }), f.ctx ?? { actor: 'agent' }) : { ok: false as const, reasons: parsed.reasons }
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

describe('a roll names a real face of the die', () => {
  const roll = (faceId: string, grammar: ['Peace' | 'Triumph', 'Wonder' | 'Bliss', 'Poignance' | 'Bliss']) =>
    ({ die: 'd20', faceId, dieSha: KNOWN_DICE.d20, method: 'test', result: { grammar } })
  const errorsFor = (r: ReturnType<typeof roll>) => {
    const out = checkMove([], { move: 'openUp', rolls: [r, r], unpacking: {
      q1: { answer: 'a', sources: ['s'] }, q2: [{ feeling: r.result.grammar[2], origin: 'rolled' }],
      q3: { answer: 'a', sources: ['s'] }, q4: [{ feeling: 'Apathy', origin: 'rolled' }],
      q5: [{ feeling: r.result.grammar[2], logic: 'l', simulated: true }, { feeling: 'Apathy', logic: 'l', simulated: true }],
      q6: { answer: 'a', simulated: true },
    } }, { actor: 'agent' })
    return out.ok ? '' : out.reasons.join('; ')
  }

  it('accepts a face with its own words', () => {
    expect(errorsFor(roll('aligned-action-001-01', ['Peace', 'Wonder', 'Poignance']))).not.toMatch(/\broll names|roll's/)
  })
  it('refuses a face that is not on the die', () => {
    expect(errorsFor(roll('aligned-action-001-99', ['Peace', 'Wonder', 'Poignance']))).toContain('is not on the d20')
  })
  it('refuses a face given other words', () => {
    expect(errorsFor(roll('aligned-action-001-01', ['Triumph', 'Bliss', 'Bliss']))).toContain("are not face aligned-action-001-01's")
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

describe('receipt witness / work-frame-cleanup-001', () => {
  const ticket = 'cmxq8fi9q06efkv9nb8r4hgtf'
  const receiptId = '6529fce0-8f3b-4e76-9ede-0dd8bc9fafc6'
  const fixture = () => {
    const receipt = { id: receiptId, ticketId: ticket, claimId: 'fixture-claim', sessionId: 'fixture-session', moveId: 'fixture-move', kind: 'move', tool: 'work_advance', evidence: { next: 'openUp' } as Record<string, unknown> }
    const native = { id: 'fixture-move', ticketId: ticket, claimId: 'fixture-claim', move: 'wakeUp', status: 'done', evidence: {} as Record<string, unknown> }
    const claim = { id: 'fixture-claim', ticketId: ticket, sessionId: 'fixture-session' }
    const ledger: LedgerWitness[] = [{docId:'doc',saveId:'save',record:{move:'wakeUp',frame:'root',cites:[ticket]}}]
    const binding = {version:1,policy:'practice',intent:'same-move',ticket,frame:'root',docId:'doc',saveId:'save'}
    const bind = () => { receipt.evidence.practiceWitness = {...binding}; native.evidence.practiceWitness = {...binding} }
    return {receipt,native,claim,ledger,bind,binding}
  }
  it('actual observed root/legacy discrepancy, reproduced without adding unknown provenance', async () => {
    const f=fixture()
    const data = {provenance:{source:'log_move',ticket,move:'openUp'}}
    const heads = [1,2].map(i=>({docId:'move-'+ticket+'-legacy-'+i,saveId:'legacy'+i}))
    const db = {boardDocHead:{findMany:async()=>heads},boardSave:{findMany:async()=>heads.map(h=>({id:h.saveId,data}))}}
    const ledger=await readLedgerWitnesses(db,ticket)
    expect(nextMove(ledger.map(w=>w.record),'root')).toMatchObject({next:'wakeUp',needs:['cites','cites includes "frame:legacy" (the composted moves)']})
    const before=JSON.stringify({f,ledger})
    const first=projectWorkFrame(ticket,'root',ledger,f.receipt,f.native,f.claim)
    expect(first).toMatchObject({status:'unbound',reason:'missing_practice_witness',receiptId,completedMove:'wakeUp',nativeNextAtReceipt:'openUp',authority:'none'})
    expect(projectWorkFrame(ticket,'root',ledger,f.receipt,f.native,f.claim)).toEqual(first)
    expect(JSON.stringify({f,ledger})).toEqual(before)
  })
  it('positive exact binding is a witness only',()=>{const f=fixture(); f.bind(); expect(projectWorkFrame(ticket,'root',f.ledger,f.receipt,f.native,f.claim)).toMatchObject({status:'matched',authority:'none'});expect(nextMove(f.ledger.map(w=>w.record),'root').next).toBe('openUp')})
  it('receipt without a matching claim is contradictory',()=>{const f=fixture();expect(projectWorkFrame(ticket,'root',f.ledger,f.receipt,f.native,null)).toMatchObject({status:'contradictory',nativeNextAtReceipt:null})})
  it('foreign claim cannot authorize',()=>{const f=fixture();f.claim.ticketId='other';expect(projectWorkFrame(ticket,'root',f.ledger,f.receipt,f.native,f.claim)).toMatchObject({status:'contradictory',nativeNextAtReceipt:null,authority:'none'})})
  it('missing accepted save remains unbound',()=>{const f=fixture();f.bind();expect(projectWorkFrame(ticket,'root',[],f.receipt,f.native,f.claim)).toMatchObject({status:'unbound',reason:'practice_save_not_found'})})
  it('stale practice save is contradictory',()=>{const f=fixture();f.bind();f.ledger[0].saveId='new';expect(projectWorkFrame(ticket,'root',f.ledger,f.receipt,f.native,f.claim)).toMatchObject({status:'contradictory',reason:'practice_save_mismatch'})})
  it('inconsistent native binding is contradictory',()=>{const f=fixture();f.bind();f.native.evidence={};expect(projectWorkFrame(ticket,'root',f.ledger,f.receipt,f.native,f.claim)).toMatchObject({status:'contradictory',reason:'native_binding_mismatch'})})
  it('another frame never inherits a root witness by stage alone',()=>{const f=fixture();f.bind();expect(projectWorkFrame(ticket,'bar:child',f.ledger,f.receipt,f.native,f.claim)).toMatchObject({status:'unbound',reason:'different_practice_frame'})})
  it('finish without practice binding is historical and does not return practice root',()=>{const f=fixture();f.receipt.kind='finish';f.receipt.tool='work_finish';f.native.move='showUp';expect(projectWorkFrame(ticket,'root',[],f.receipt,f.native,f.claim)).toMatchObject({status:'unbound',completedMove:'showUp',nativeNextAtReceipt:null,authority:'none'});expect(nextMove([],'root').next).toBe('wakeUp')})
  it('no native receipt still grants no authority',()=>{expect(projectWorkFrame(ticket,'root',[],null,null,null)).toMatchObject({status:'unbound',reason:'no_native_completion',authority:'none'})})
})

describe('next_move names everything log_move asks of a Clean Up', () => {
  const roll = (a: string, b: string, c: string) => ({ die: 'd20', faceId: 'x', dieSha: 'a'.repeat(64), method: 'test', result: { grammar: [a, b, c] } })
  const after = (rolls?: unknown[]) => nextMove([{ move: 'wakeUp' }, { move: 'openUp', ...(rolls ? { rolls } : {}) }] as MoveRecord[])

  it('lists block and card, and suggests the card from the rolled present to the rolled desired', () => {
    const answer = after([roll('Peace', 'Peace', 'Bliss'), roll('Poignance', 'Peace', 'Peace')])
    expect(answer.next).toBe('cleanUp')
    expect(answer.needs[0]).toBe('block')
    expect(answer.needs[1]).toContain('card (')
    const card = answer.needs[1].match(/points to (\w+)/)?.[1]
    expect(card).toBeTruthy()
    expect(moveById(card!)).toBeTruthy()
    expect(card!.startsWith('water')).toBe(true)
  })

  it('suggests a real card for every pair of die words', () => {
    const words = ['Bliss', 'Triumph', 'Peace', 'Wonder', 'Poignance']
    for (const desired of words) for (const present of words) {
      const card = after([roll(desired, desired, desired), roll(present, present, present)]).needs[1].match(/points to (\w+)/)?.[1]
      expect(card && moveById(card), `${present} to ${desired}`).toBeTruthy()
    }
  })

  it('asks for a card without suggesting one when nothing was rolled', () => {
    expect(after().needs[1]).toBe('card (an Emotional Alchemy move id such as fire_earth), or bar (the BAR this move made)')
  })
})

describe('new native Clean Up clearance admission', () => {
  const ledger: MoveRecord[] = [{ move: 'wakeUp' }, { move: 'openUp' }]
  const proof = { blocked: 'receipt:blocked', cleared: 'receipt:cleared', compost: 'receipt:owned-compost', recurrence: 'receipt:recurrence' }
  const ctx: MoveContext = { actor: 'agent', requireClearance: true }
  const record: MoveRecord = { move: 'cleanUp', block: 'root weed', clearance: proof }
  it('refuses naming-only Clean Up, leaving the same legal next move', () => {
    expect(checkMove(ledger, {move:'cleanUp', block:'root weed'}, ctx).ok).toBe(false)
    expect(nextMove(ledger).next).toBe('cleanUp')
    expect(nextMove(ledger).needs.some(n => n.includes('clearance'))).toBe(true)
  })
  it('refuses caller-supplied receipt IDs without server verification', () => {
    expect(checkMove(ledger,record,ctx).ok).toBe(false)
  })
  it('refuses reused receipts and mismatched verification', () => {
    expect(checkMove(ledger,{...record,clearance:{...proof, cleared:proof.blocked}}, {...ctx,verifiedClearance:proof}).ok).toBe(false)
    expect(checkMove(ledger,record,{...ctx,verifiedClearance:{...proof,compost:'receipt:foreign'}}).ok).toBe(false)
  })
  it('admits exact trusted receipt set in rule test only', () => {
    expect(checkMove(ledger,record,{...ctx,verifiedClearance:proof}).ok).toBe(true)
  })
  it('retains old receipt read semantics and refuses incomplete shape', () => {
    expect(checkMove(ledger,{move:'cleanUp',block:'legacy'}, {actor:'agent'}).ok).toBe(true)
    expect(parseMoveRecord({move:'cleanUp',block:'weed',clearance:{blocked:'receipt:blocked'}}).ok).toBe(false)
  })
})
