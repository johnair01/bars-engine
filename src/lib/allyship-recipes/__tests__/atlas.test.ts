import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildAtlas, deckSha256, moveCards, sayTheThing } from '../build'
import { applyToLedger, compileRecipe, validateRecipe } from '../compile'
import { replayReceipt } from '../receipt'
import type { Recipe } from '../types'

const raw = readFileSync(join(process.cwd(), 'public/allyship-deck/allyship-deck.json'), 'utf8')
const deck = JSON.parse(raw)
const sha = deckSha256(raw)
const cards = moveCards(deck)
const atlas = buildAtlas(deck, sha)
const say = sayTheThing(deck, sha)

// 120/120 source coverage, one recipe per card, card ids preserved
assert.equal(cards.length, 120)
assert.equal(atlas.length, 120)
assert.deepEqual(new Set(atlas.map((r) => r.originMoveId)), new Set(cards.map((c) => c.id)))
for (const c of cards) {
  const r = atlas.find((x) => x.originMoveId === c.id)!
  assert.equal(r.source.sourceWording.primaryQuestion, c.primaryQuestion)
  assert.equal(r.source.sourceWording.campaignQuestion, c.campaignQuestion)
  assert.equal(r.originDomain, c.domain)
  assert.equal(r.originOperation, c.operation)
  assert.equal(r.originMove, c.move)
}

// dependency integrity, no cycles, agency
for (const r of [...atlas, say]) {
  const v = validateRecipe(r)
  assert.deepEqual(v.errors, [])
}

// proposed mappings are marked; authored mappings point at a real card
const ids = new Set(cards.map((c) => c.id))
for (const r of [...atlas, say]) {
  for (const s of r.subquests) {
    if (s.moveId) assert.ok(ids.has(s.moveId), `${r.recipeId}/${s.key} names missing card`)
    if (s.key !== 'origin' && s.key !== 'name_it') assert.equal(s.mapping, 'proposed')
  }
}

// Say the Thing: three domains, origin vs descendant domains, optional paths
assert.equal(say.originDomain, 'RAISE_AWARENESS')
const domains = new Set(say.subquests.map((s) => s.domain))
assert.deepEqual([...domains].sort(), ['DIRECT_ACTION', 'GATHERING_RESOURCES', 'RAISE_AWARENESS', 'SKILLFUL_ORGANIZING'])
assert.ok(say.dependencies.some((d) => !d.required), 'has an optional path')
const sq = compileRecipe(say)
assert.ok(sq.every((q) => q.originDomain === 'RAISE_AWARENESS'))
assert.ok(sq.some((q) => q.domain === 'DIRECT_ACTION' && q.originDomain !== q.domain))
assert.ok(sq.every((q) => q.status === 'offered'), 'nothing auto-completed')

// stable ids and replay: no duplicate quests
const ledger = new Map()
const first = applyToLedger(ledger, sq)
const second = applyToLedger(ledger, compileRecipe(say))
assert.equal(first.added, 4)
assert.deepEqual(second, { added: 0, skipped: 4 })
const all = new Map()
for (const r of atlas) applyToLedger(all, compileRecipe(r))
const again = applyToLedger(all, atlas.flatMap(compileRecipe))
assert.equal(again.added, 0)
assert.equal(new Set(atlas.flatMap(compileRecipe).map((q) => q.questId)).size, atlas.flatMap(compileRecipe).length, 'ids unique')

// receipt is deterministic and covers 120/120
const a = replayReceipt(atlas, cards.map((c) => c.id))
const b = replayReceipt(buildAtlas(deck, sha), cards.map((c) => c.id))
assert.deepEqual(a, b)
assert.equal(a.sourceCovered, 120)

// cycle detection works
const bad: Recipe = JSON.parse(JSON.stringify(say))
bad.dependencies.push({ from: 'name_it', to: 'publish_to_facebook_and_instagram', required: true })
assert.ok(validateRecipe(bad).errors.some((e) => e.includes('cycle')))
const dangling: Recipe = JSON.parse(JSON.stringify(say))
dangling.dependencies.push({ from: 'name_it', to: 'nope', required: false })
assert.ok(validateRecipe(dangling).errors.some((e) => e.includes('unknown')))
const auto: Recipe = JSON.parse(JSON.stringify(say))
;(auto.agency as { autoPost: boolean }).autoPost = true
assert.ok(validateRecipe(auto).errors.some((e) => e.includes('automatic')))

// privacy: private inputs never appear in compiled quests; no author playtest fields
const dump = JSON.stringify(atlas.flatMap(compileRecipe))
assert.ok(!/answer|playtest|note_for_others/.test(dump))

console.log('allyship-recipes: all assertions passed', JSON.stringify(a))
