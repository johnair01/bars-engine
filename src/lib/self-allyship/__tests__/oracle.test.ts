import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  DIE_REVISION, FACES, MAX_ROLLS, SYNTHETIC_PATREON_BAR, WORD_READINGS, clarityQuestion, confirmAction, confirmClarification,
  deckCandidates, oracleReceipt, readWord, refinedBar, replayCheck, rollClarity, rollDirection, rollFace, seeded, startSession,
  weightingFit,
} from '../oracle'
import { fnv1a } from '../receipt'

// the die is the recovered artifact, byte for byte
const bytes = readFileSync(path.join(process.cwd(), 'src/lib/self-allyship/oracle/faces-001.json'))
assert.strictEqual(createHash('sha256').update(bytes).digest('hex'), DIE_REVISION.sha256, 'faces match the recorded sha')
assert.strictEqual(FACES.length, 20)
assert.deepStrictEqual(FACES.map((f) => f.face), Array.from({ length: 20 }, (_, i) => i + 1))
assert.ok(FACES.every((f) => f.grammar.length === 3))

// Wonder stays Wonder; the contract reads it as Excitement (Metal) through an alias, recorded not renamed
assert.deepStrictEqual(WORD_READINGS.Wonder, { dieWord: 'Wonder', element: 'metal', contractName: 'Excitement', via: 'alias' })
assert.strictEqual(WORD_READINGS.Bliss.via, 'name')
assert.strictEqual(WORD_READINGS.Poignance.element, 'water')
assert.throws(() => readWord('Grief' as never), /no reading/, 'a word outside the five is never guessed')

// rolling: all 20 faces reachable, rejection sampling refuses the biased tail
assert.strictEqual(rollFace(() => 7).face, 8)
let calls = 0
assert.strictEqual(rollFace(() => (calls++ === 0 ? 4294967290 : 3)).face, 4, 'tail value is rejected and redrawn')
const seen = new Set<number>()
const r = seeded(7)
for (let i = 0; i < 2000; i++) seen.add(rollFace(r).face)
assert.strictEqual(seen.size, 20)

// session: direction once, clarity once, no third, no recursion
const doms = ['RAISE_AWARENESS', 'DIRECT_ACTION'] as const
let s = startSession(SYNTHETIC_PATREON_BAR, [...doms], 'satisfaction-first')
assert.throws(() => rollClarity(s, seeded(1)), /direction first/)
s = rollDirection(s, seeded(11))
assert.throws(() => rollDirection(s, seeded(2)), /already rolled/)
assert.strictEqual(s.rolls[0].dieRevisionSha, DIE_REVISION.sha256)
assert.strictEqual(s.rolls[0].geometry, 'provisional')
assert.deepStrictEqual(Object.keys(s.rolls[0].orientation), ['source', 'mediator', 'destination'])
s = rollClarity(s, seeded(12))
assert.strictEqual(s.rolls.length, MAX_ROLLS)
assert.throws(() => rollClarity(s, seeded(3)), /at most 2/)
assert.ok(clarityQuestion(s)!.length > 10)

// weighting only labels
const wonderFace = FACES.find((f) => f.grammar.includes('Wonder'))!
const noWonder = FACES.find((f) => !f.grammar.includes('Wonder'))!
assert.strictEqual(weightingFit(wonderFace, 'satisfaction-first'), 'fits')
assert.strictEqual(weightingFit(noWonder, 'satisfaction-first'), 'does-not-fit')
assert.strictEqual(weightingFit(FACES[1], 'meaning-accomplishment'), 'fits') // Poignance>Bliss>Triumph
assert.strictEqual(weightingFit(FACES[0], 'meaning-accomplishment'), 'does-not-fit')
assert.strictEqual(weightingFit(FACES[0], 'none'), 'not-selected')
const same = rollDirection(startSession(SYNTHETIC_PATREON_BAR, [...doms], 'none'), seeded(11))
assert.strictEqual(same.rolls[0].faceId, s.rolls[0].faceId, 'weighting never changes the roll')

// player confirmation only
assert.throws(() => confirmClarification(s, '   '), /words/)
s = confirmClarification(s, 'The launch page is what is unfinished.')
s = confirmAction(s, 'Send the draft to Sam tonight.')

// source BAR preserved
const before = JSON.stringify(SYNTHETIC_PATREON_BAR)
const rb = refinedBar(s)
assert.strictEqual(JSON.stringify(SYNTHETIC_PATREON_BAR), before)
assert.strictEqual(s.source.text, SYNTHETIC_PATREON_BAR.text)
assert.strictEqual(rb.parent.id, SYNTHETIC_PATREON_BAR.id)
assert.strictEqual(rb.parent.textHash, fnv1a(SYNTHETIC_PATREON_BAR.text))
assert.deepStrictEqual(rb.parent.emotionalProvenance, SYNTHETIC_PATREON_BAR.emotionalProvenance)
assert.strictEqual(rb.status, 'proposed')
assert.strictEqual(rb.assigned, false)
assert.strictEqual(rb.authored.action, 'Send the draft to Sam tonight.')
assert.strictEqual(rb.suggested.length, 2)

// deck integration: points at authored cards by id, in the chosen domains only
const deck = JSON.parse(readFileSync(path.join(process.cwd(), 'public/allyship-deck/allyship-deck.json'), 'utf8')).cards
for (const c of deckCandidates(s)) {
  assert.strictEqual(c.cardIds.length, 12, '2 domains x 6 faces for that move')
  assert.ok(c.cardIds.every((id) => deck.some((d: { id: string; domain: string }) => d.id === id && (doms as readonly string[]).includes(d.domain))))
}

// receipt: metadata only by default, replayable, tamper-evident
const rc = oracleReceipt(s)
assert.strictEqual(rc.wordsIncluded, false)
assert.ok(!JSON.stringify(rc).includes('Sam') && !JSON.stringify(rc).includes('supporters'))
assert.deepStrictEqual(replayCheck(rc), [])
assert.deepStrictEqual(replayCheck(JSON.parse(JSON.stringify(rc))), [])
assert.ok(replayCheck({ ...rc, weighting: 'none' }).includes('checksum mismatch'))
const withWords = oracleReceipt(s, { includeWords: true })
assert.strictEqual(withWords.words!.source, SYNTHETIC_PATREON_BAR.text)
assert.deepStrictEqual(replayCheck(withWords), [])
assert.strictEqual(JSON.stringify(oracleReceipt(s)), JSON.stringify(oracleReceipt(s)), 'deterministic')
console.log('oracle: all checks passed')
