/** Writes public/allyship-recipes/atlas.json from the deck. Deterministic: no timestamps. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { buildAtlas, deckSha256, moveCards, sayTheThing } from '../src/lib/allyship-recipes/build'
import { replayReceipt, receiptText } from '../src/lib/allyship-recipes/receipt'

const raw = readFileSync('public/allyship-deck/allyship-deck.json', 'utf8')
const deck = JSON.parse(raw)
const sha = deckSha256(raw)
const atlas = buildAtlas(deck, sha)
const say = sayTheThing(deck, sha)
const receipt = replayReceipt(atlas, moveCards(deck).map((c) => c.id))
mkdirSync('public/allyship-recipes', { recursive: true })
writeFileSync('public/allyship-recipes/atlas.json', JSON.stringify({ receipt, receiptText: receiptText(receipt), synthetic: say, recipes: atlas }, null, 1) + '\n')
console.log(receiptText(receipt))
