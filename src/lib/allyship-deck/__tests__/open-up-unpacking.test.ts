import * as assert from 'node:assert'
import { assembleDeck } from '../assemble'
import {
  OPEN_UP_ALL_DOMAINS,
  OPEN_UP_ALL_OPERATIONS,
  OPEN_UP_UNPACKING_QUESTIONS,
  buildExperienceBarDraft,
  resolveOpenUpPractice,
} from '../open-up-unpacking'

const openUp = assembleDeck().cards.filter((c) => c.kind === 'move' && c.move === 'open_up')
assert.strictEqual(openUp.length, OPEN_UP_ALL_OPERATIONS.length * OPEN_UP_ALL_DOMAINS.length, '24 Open Up cards')
assert.strictEqual(OPEN_UP_UNPACKING_QUESTIONS.length, 6)
assert.strictEqual(OPEN_UP_UNPACKING_QUESTIONS[5].options?.length, 6, 'six self-sabotaging beliefs')

const titles = new Set<string>()
for (const card of openUp) {
  for (const mode of ['quick', 'deep'] as const) {
    const p = resolveOpenUpPractice(card.id, mode)
    assert.strictEqual(p.questions, OPEN_UP_UNPACKING_QUESTIONS, `${card.id} shares the one definition`)
    assert.strictEqual(p.askKeys.length, mode === 'quick' ? 4 : 6)
    assert.strictEqual(p.distinctive.primaryQuestion, (card as any).primaryQuestion, 'card question preserved')
    assert.ok(p.framingQuestion.length > 0)
  }
  assert.strictEqual(resolveOpenUpPractice(card.id, 'deep', 'other').framingQuestion, (card as any).campaignQuestion)
  titles.add((card as any).title)
}
assert.ok(titles.size >= 20, 'cards stay distinct')

// other basic moves are untouched
const wake = assembleDeck().cards.find((c) => c.kind === 'move' && c.move === 'wake_up')!
assert.throws(() => resolveOpenUpPractice(wake.id, 'deep'), /not an Open Up card/)

// Experience BAR: provenance kept, nothing fabricated
const id = openUp[0].id
const mk = (key: any, speaker: any = 'player_fiction') => ({ key, text: `answer ${key}`, speaker, speakerName: speaker === 'player_fiction' ? 'Rain Bell' : 'Author' })
const full = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].map((k, i) => mk(k, i === 5 ? 'author_disclosure' : 'player_fiction'))
const bar = buildExperienceBarDraft(id, 'deep', full)
assert.deepStrictEqual(bar.provenance, { player_fiction: 5, author_disclosure: 1 })
assert.strictEqual(bar.minted, false)
assert.strictEqual(bar.satisfactionClaimed, false)
assert.throws(() => buildExperienceBarDraft(id, 'deep', full.slice(0, 5)), /q6 unanswered/)
assert.doesNotThrow(() => buildExperienceBarDraft(id, 'quick', full.slice(0, 4)))
const q5 = OPEN_UP_UNPACKING_QUESTIONS.find((q) => q.key === 'q5')!
assert.ok(!/\bQ\d\b/.test(q5.prompt), 'Q5 names the feeling, not a question number')
assert.throws(() => buildExperienceBarDraft(id, 'deep', full.map((a) => ({ ...a, speakerName: '' }))), (e: Error) => /character's name/.test(e.message) && !/\bq\d\b/.test(e.message))
console.log('open-up-unpacking: ok (24 cards, both modes)')
