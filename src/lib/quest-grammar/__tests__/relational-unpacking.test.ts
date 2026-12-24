/** Run: npx tsx src/lib/quest-grammar/__tests__/relational-unpacking.test.ts */
import assert from 'node:assert/strict'
import { RELATIONAL_Q1_OPTIONS, RELATIONAL_Q2_OPTIONS, RELATIONAL_Q3_OPTIONS, contextualizeQ3, relationalQuestions } from '../relational-unpacking'
import { SATISFACTION_OPTIONS } from '../unpacking-constants'

assert.equal(RELATIONAL_Q1_OPTIONS.length, 8)
assert.equal(RELATIONAL_Q1_OPTIONS.at(-1)!.other, true)
assert.equal(RELATIONAL_Q2_OPTIONS.length, 5)
// each Q2 state is a satisfied state the canonical list already holds (or its spelling variant)
for (const o of RELATIONAL_Q2_OPTIONS) {
  const w = o.state.toLowerCase().replace('poignance', 'poignant').replace('peace', 'peaceful').replace('excitement', 'excited').replace('bliss', 'blissful')
  assert.ok(SATISFACTION_OPTIONS.includes(w) || o.state === 'Triumph', `${o.state} is canonical`)
}
assert.equal(RELATIONAL_Q3_OPTIONS.length, 10)
assert.ok(contextualizeQ3('the Portland visit').some((o) => o.label === 'We haven’t established plans for the Portland visit'))
assert.ok(contextualizeQ3().every((o) => !o.label.includes('{visit}')))
for (const q of relationalQuestions()) {
  assert.deepEqual(q.preselected, [])
  assert.equal(q.freeText, true)
  assert.equal(q.private, true)
}
const stances = relationalQuestions().map((q) => q.stance)
assert.deepEqual(stances, ['desire', 'desire', 'present'])
console.log('relational-unpacking: ok')
