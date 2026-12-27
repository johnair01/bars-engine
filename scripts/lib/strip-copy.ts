/**
 * Keeps card wording out of published pages. A built page carries ids and the words its logic needs; a card's text
 * comes from POST /api/card-copy, which saves it as the signed-in player's private BAR.
 * Every list here says what to KEEP, so a field added to the source data later stays out until someone lists it.
 */
type Obj = Record<string, unknown>
const keep = (o: Obj, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]))

export const FACE_KEYS = ['id', 'face', 'move', 'grammar'] as const
export const DECK_CARD_KEYS = ['id', 'num', 'kind', 'move', 'operation', 'domain', 'outputBar', 'defaultSubject', 'status'] as const
export const ATLAS_ROW_KEYS = ['neutralId', 'sourceId', 'num', 'move', 'face', 'domain', 'domainAbbr', 'stableOperation', 'outputType', 'capabilities', 'channelsRestorable'] as const
export const DIALECT_KEYS = ['id', 'label', 'status'] as const

export const stripFaces = (faces: Obj[]) => faces.map((f) => keep(f, FACE_KEYS))
export const stripDeck = (deck: Obj) => ({ ...keep(deck, ['version', 'counts']), cards: (deck.cards as Obj[]).map((c) => keep(c, DECK_CARD_KEYS)) })
/** The oracle reads only each element's feeling words from the contract. recipe.ts, which shares its bundle, also maps
 *  each element's question logic and the reservations as it loads, so those keep their shape and lose their words. */
export const stripContract = (c: Obj) => ({
  ...keep(c, ['id', 'version']),
  elements: (c.elements as Obj[]).map((e) => ({
    ...keep(e, ['element', 'channel', 'feeling', 'satisfied', 'dissatisfied']),
    logic: { object: '', source: '', ask_satisfied: { text: '', source: '' }, ask_dissatisfied: { text: '', source: '' } },
  })),
  reservations: [],
})
export const stripAtlasRows = (rows: object[]) => rows.map((r) => keep(r as Obj, ATLAS_ROW_KEYS))
export const stripDialects = (dialects: object[]) => dialects.map((d) => keep(d as Obj, DIALECT_KEYS))
