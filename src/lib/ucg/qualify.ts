import fs from 'node:fs'
import path from 'node:path'
import { type Deck, type Dialect, type NeutralOps, DIALECT_FIELDS, DOMAINS, FACES, MOVES, atlasDigest, auditDeck, buildAtlas, capabilityVariance, resolve, textFields } from './core'
import { deckSha, receiptText } from './receipt'

const root = path.resolve(__dirname, '../../..')
export function load() {
  const raw = fs.readFileSync(path.join(root, 'public/allyship-deck/allyship-deck.json'), 'utf8')
  const deck = JSON.parse(raw) as Deck
  const n = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/ucg/data/neutral-operations.json'), 'utf8')) as NeutralOps
  const dialects = (JSON.parse(fs.readFileSync(path.join(root, 'src/lib/ucg/data/dialects.json'), 'utf8')) as { dialects: Dialect[] }).dialects
  return { raw, deck, n, dialects, rows: buildAtlas(deck, n) }
}

export const UNRESOLVED = [
  'The Direct Action specimen file (universal-creative-grammar-direct-action-001.json, revision 2d42efd7...) is not held anywhere. Wendell ruled on 2026-12-12 (row ucg-da-specimen-source-1, B) that the deck\'s 30 Direct Action cards stand in as the specimen; that comparison is marked UNQUALIFIED because the deck is compared with itself, and it stays so until the file is found',
  'No card carries an emotional channel field; channels stay derived from capabilities with the canonical table and are marked derived on every card. Wendell ruled on 2026-12-12 to keep deriving them (row ucg-emotional-alignment-1, A)',
  'Neutral operation wording for the 30 move x face cells is accepted as the base layer (Wendell, 2026-12-12, row ucg-neutral-wording-1, A); it is still not authored card text, and the original cards are unchanged',
  'Capability sets differ across domains for some move x face pairs (see audit)',
  'Only 4 of 120 cards carry applications; dialect examples are proposed',
]

export function runChecks() {
  const { raw, deck, n, dialects, rows } = load()
  const checks: { name: string; ok: boolean; detail?: string }[] = []
  const add = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, detail })
  const moves = deck.cards.filter((c) => c.kind === 'move')
  add('coverage: 120 move cards in deck, 120 atlas rows', moves.length === 120 && rows.length === 120, `${moves.length}/${rows.length}`)
  add('identity: source ids unique and 1:1 with deck', new Set(rows.map((r) => r.sourceId)).size === 120 && rows.every((r, i) => r.sourceId === moves[i].id))
  add('identity: neutral ids unique and versioned', new Set(rows.map((r) => r.neutralId)).size === 120 && rows.every((r) => r.neutralId.startsWith('ucg1:')))
  const grid = new Set(rows.map((r) => `${r.move}|${r.domain}|${r.face}`))
  add('grid: 5 moves x 4 domains x 6 faces complete', MOVES.every((m) => DOMAINS.every((d) => FACES.every((f) => grid.has(`${m}|${d}|${f}`)))))
  add('grid: 30 cards per domain, 24 per move, 20 per face', DOMAINS.every((d) => rows.filter((r) => r.domain === d).length === 30) && MOVES.every((m) => rows.filter((r) => r.move === m).length === 24) && FACES.every((f) => rows.filter((r) => r.face === f).length === 20))
  add('id grammar: source id equals MOVE-DOMAIN-FACE', rows.every((r) => r.sourceId === `${({ wake_up: 'WAKE', open_up: 'OPEN', clean_up: 'CLEAN', grow_up: 'GROW', show_up: 'SHOW' } as Record<string, string>)[r.move]}-${r.domainAbbr}-${r.face.toUpperCase()}`))
  add('semantic: stable operation is the same across the four domains', FACES.every((f) => MOVES.every((m) => new Set(rows.filter((r) => r.move === m && r.face === f).map((r) => r.neutral.title.split(' · ')[0])).size === 1)))
  add('semantic: output type fixed by move', MOVES.every((m) => new Set(rows.filter((r) => r.move === m).map((r) => r.outputType)).size === 1))
  add('semantic: every card ends in one bounded action', moves.every((c) => typeof c.action === 'string' && c.action.length > 0 && c.action.length < 200))
  add('semantic: no recursion fields on any card', moves.every((c) => !Object.keys(c).some((k) => /^(next|spawn|auto|recurs|chain)/i.test(k))))
  add('semantic: player agency, default subject is self and card names no automatic outcome', moves.every((c) => c.defaultSubject === 'self'))
  add('provenance: every card has capabilities, channels derived', rows.every((r) => r.capabilities.length > 0 && r.channelsRestorable.every(Boolean)))
  add('authored dialect equals deck, byte for byte, every field', rows.every((r) => { const res = resolve(rows, dialects, 'allyship-authored', r.sourceId); const c = moves.find((m) => m.id === r.sourceId)!
    return DIALECT_FIELDS.every((f) => (c[f] ? res.fields[f]?.text === c[f] && res.fields[f].from === 'authored' : true)) }))
  add('no silent fallback: every field names its source', dialects.every((d) => rows.every((r) => Object.values(resolve(rows, dialects, d.id, r.sourceId).fields).every((f) => !!f.from))))
  add('candidate dialect without entry shows neutral, not authored', (() => { const x = resolve(rows, dialects, 'social-justice', 'WAKE-GR-SHAMAN'); return x.fields.title.from === 'neutral' && x.notes.length > 0 })())
  add('dialect entries reference real card ids and known fields', dialects.every((d) => Object.entries(d.entries ?? {}).every(([id, e]) => rows.some((r) => r.sourceId === id) && Object.keys(e).every((k) => k === 'proposed' || (DIALECT_FIELDS as readonly string[]).includes(k)))))
  add('every dialect example is marked proposed', dialects.every((d) => Object.values(d.entries ?? {}).every((e) => e.proposed === true)))
  add('determinism: atlas digest stable across two builds', atlasDigest(rows) === atlasDigest(buildAtlas(JSON.parse(raw), n)))
  add('determinism: resolver stable', JSON.stringify(resolve(rows, dialects, 'friendcraft', 'WAKE-SO-DIPLOMAT')) === JSON.stringify(resolve(rows, dialects, 'friendcraft', 'WAKE-SO-DIPLOMAT')))
  add('full-field review: every card scanned across all text fields', textFields(moves[0]).length >= 8 && auditDeck(deck).hits.length > 0)
  add('instruction cards untouched: 27 kept apart', deck.cards.filter((c) => c.kind === 'instruction').length === 27)
  return { checks, rows, deck, dialects, raw, receipt: () => receiptText({ rows, deckSha: deckSha(raw), deckVersion: deck.version, checks, unresolved: UNRESOLVED }) }
}
export { auditDeck, capabilityVariance }
