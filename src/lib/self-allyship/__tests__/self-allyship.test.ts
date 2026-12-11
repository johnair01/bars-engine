import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  DECK, INSTRUCTION_CARDS, MOVE_CARDS, applyFilter, baselineGap, cardReading, declined, domainCards, domainGrid,
  q5Bindings, resolveCampaign, subBars, syntheticFixture, unionCards, unknown, value, type SelfAllyshipState,
} from '../resolver'
import { DOMAIN_KEYS, FEELING_WORDS, Q5_MEANINGS, RESERVATIONS } from '../recipe'
import { buildReceipt, fnv1a, receiptText, stableStringify } from '../receipt'

// exact source IDs: the resolver reads the deck file itself
const raw = JSON.parse(readFileSync(path.join(process.cwd(), 'public/allyship-deck/allyship-deck.json'), 'utf8'))
assert.deepStrictEqual(DECK.cards.map((c) => c.id), raw.cards.map((c: { id: string }) => c.id), 'ids and order come from the file')
assert.strictEqual(MOVE_CARDS.length, 120)
assert.strictEqual(INSTRUCTION_CARDS.length, 27)

// 30 per domain, 120 over all four, no duplicates, stable order
for (const d of DOMAIN_KEYS) {
  const cs = domainCards(d)
  assert.strictEqual(cs.length, 30, `${d} has 30`)
  assert.strictEqual(new Set(cs.map((c) => c.id)).size, 30)
  assert.ok(cs.every((c) => c.status === 'authored'))
  const grid = domainGrid(d)
  assert.strictEqual(grid.length, 5)
  assert.ok(grid.every((row) => row.length === 6 && row.every((c) => c !== null)), `${d} grid is 5 x 6, all present`)
}
const all = unionCards([...DOMAIN_KEYS])
assert.strictEqual(all.length, 120)
assert.strictEqual(new Set(all.map((c) => c.id)).size, 120)
assert.deepStrictEqual(all.map((c) => c.id), raw.cards.filter((c: { kind: string }) => c.kind === 'move').map((c: { id: string }) => c.id), 'deck order')

// multi-domain union by id: order of selection and repeats do not matter
const a = unionCards(['DIRECT_ACTION', 'RAISE_AWARENESS', 'DIRECT_ACTION'])
const b = unionCards(['RAISE_AWARENESS', 'DIRECT_ACTION'])
assert.deepStrictEqual(a.map((c) => c.id), b.map((c) => c.id))
assert.strictEqual(a.length, 60)
assert.deepStrictEqual(unionCards([]), [], 'nothing selected, nothing defaulted')
assert.strictEqual(unionCards(['BOGUS' as never]).length, 0, 'unknown domain is not guessed')

// wording preserved: card text equals the file's text
for (const c of MOVE_CARDS) {
  const src = raw.cards.find((x: { id: string }) => x.id === c.id)
  assert.strictEqual(c.title, src.title)
  assert.strictEqual(c.primaryQuestion, src.primaryQuestion)
  assert.strictEqual(c.campaignQuestion, src.campaignQuestion)
}

// instruction cards stay distinct from move cards
const camp = resolveCampaign(syntheticFixture())
assert.strictEqual(camp.instructionCardIds.length, 27)
assert.ok(camp.instructionCardIds.every((id) => !camp.cardIds.includes(id)))
assert.strictEqual(camp.cardIds.length, 60)
assert.deepStrictEqual(camp.perDomainCounts, { RAISE_AWARENESS: 30, DIRECT_ACTION: 30 })

// filters never silently exclude
const f = applyFilter(all, { moves: ['wake_up'] })
assert.strictEqual(f.shown.length, 120)
assert.strictEqual(f.hiddenCount, 0)
assert.strictEqual(f.matching.length, 24)
const hidden = applyFilter(all, { moves: ['wake_up'], faces: ['sage'] }, true)
assert.strictEqual(hidden.shown.length, 4)
assert.strictEqual(hidden.hiddenCount, 116, 'hiding is counted, never silent')
assert.strictEqual(applyFilter(all, {}).matching.length, 120, 'empty filter matches all')

// self vs other reading keeps the card's own wording
const card = all[0]
assert.strictEqual(cardReading(card, 'self').question, card.primaryQuestion)
assert.strictEqual(cardReading(card, 'other').question, card.campaignQuestion)
assert.strictEqual(cardReading(card, 'collective').question, card.campaignQuestion)
assert.strictEqual(cardReading(card, 'self').cardDefault, card.defaultSubject)

// shared sub-BAR identity: six, linked to root and creation, one id across domains
const fx = syntheticFixture()
const sb = subBars(fx)
assert.strictEqual(sb.length, 6)
assert.deepStrictEqual(sb.map((s) => s.reservation), RESERVATIONS.map((r) => r.id))
assert.ok(sb.every((s) => s.rootId === fx.rootId && s.creationId === fx.creationId))
const notReady = sb.find((s) => s.reservation === 'not_ready')!
assert.deepStrictEqual(notReady.domains, ['RAISE_AWARENESS', 'DIRECT_ACTION'].sort((x, y) => DOMAIN_KEYS.indexOf(x as never) - DOMAIN_KEYS.indexOf(y as never)))
assert.strictEqual(notReady.id, 'fixture-root-001.q6.not_ready')
assert.strictEqual(new Set(sb.map((s) => s.id)).size, 6)
assert.deepStrictEqual(sb.filter((s) => s.held).map((s) => s.reservation), ['dont_belong', 'not_ready'])
// declining Q6 holds none and invents none
const noQ6 = subBars({ ...fx, q6: declined() })
assert.ok(noQ6.every((s) => !s.held))

// Q5: canonical meanings, bound to creation, neutral emotion is Peace/Apathy about detachment
const q5 = q5Bindings(fx)
assert.ok(q5.every((q) => q.creationId === fx.creationId && q.rootId === fx.rootId))
const earth = q5.find((q) => q.element === 'earth')!
assert.strictEqual(earth.feelingName, 'Apathy')
assert.strictEqual(earth.canonicalObject, 'detachment')
assert.strictEqual(earth.playerObject.kind, 'unknown', 'unknown stays unknown')
assert.strictEqual(Q5_MEANINGS.earth.satisfied, 'Peace')
assert.strictEqual(FEELING_WORDS.length, 10)

// baseline: player's numbers; unknown or declined gives no gap
assert.strictEqual(baselineGap(fx), 5)
assert.strictEqual(baselineGap({ ...fx, baseline: unknown() }), null)
assert.strictEqual(baselineGap({ ...fx, desiredRating: declined() }), null)

// unknown creation is a valid start; recipe still resolves with no domains
const bare: SelfAllyshipState = {
  ...fx, creation: unknown(), express: unknown(), wake: [], desiredSatisfactions: [], currentDissatisfactions: [], q5: [],
  q6: value([]), domains: [], reservationEdges: [], practical: [],
}
const bareCamp = resolveCampaign(bare)
assert.strictEqual(bareCamp.cardIds.length, 0)
assert.strictEqual(bareCamp.instructionCardIds.length, 27)

// determinism: same state, same bytes
assert.strictEqual(stableStringify(resolveCampaign(fx)), stableStringify(resolveCampaign(syntheticFixture())))
assert.strictEqual(fnv1a('abc'), '1a47e90b')

// receipt: provenance, privacy, no inferred completion, evidence distinct from satisfaction
const practice = [
  { cardId: all[0].id, performedByPlayer: true, evidence: { observed: 'seen' as const, note: 'sent the message' }, satisfaction: value(4) },
  { cardId: all[1].id, performedByPlayer: false, evidence: { observed: 'unknown' as const }, satisfaction: declined<number>() },
]
const r = buildReceipt(fx, practice)
const txt = receiptText(r)
assert.strictEqual(r.wordsIncluded, false)
assert.ok(!txt.includes('repair night') && !txt.includes('proud') && !txt.includes('sent the message'), 'no player words by default')
assert.strictEqual(r.cardCount, 60)
assert.strictEqual(r.deckVersion, DECK.version)
assert.strictEqual(r.practice[0].satisfaction, '4')
assert.strictEqual(r.practice[0].evidence.observed, 'seen')
assert.strictEqual(r.practice[1].performedByPlayer, false, 'not performed stays not performed')
assert.strictEqual(r.practice[1].satisfaction, 'declined')
assert.strictEqual(buildReceipt(fx, practice).checksum, r.checksum, 'replay gives the same checksum')
assert.notStrictEqual(buildReceipt({ ...fx, domains: ['DIRECT_ACTION'] }, practice).checksum, r.checksum)
const w = buildReceipt(fx, practice, { includeWords: true })
assert.strictEqual(w.words?.creation, 'Run a weekly neighborhood repair night', 'exact words when the player opts in')
assert.strictEqual(w.words?.express, 'I want people to show up with tools and leave proud.')
assert.strictEqual(w.practice[0].evidence.note, 'sent the message')

console.log('self-allyship tests ok')
