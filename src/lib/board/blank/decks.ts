/**
 * The board's decks, worked out from the store each time the board is read and never saved (Wendell, 2026-12-26: "Why
 * are we still making copies?"). A deck is one strand's open questions. A question's strand is its own `list`; else the
 * project sheet whose waiting lines name it; else the sheet that names a sibling id (the same first two parts); else the
 * loose deck. The cards the sheet names come first, then the rest in board order, never shuffled.
 *
 * six-faces-council's board/decks.py holds the same rule for its own tools. `SheetOrder` is the one thing the store
 * cannot answer yet: which questions each sheet names, sent by board/live_lists.py until the sheets live here too.
 */
export type SheetOrder = Record<string, string[]>
export interface Card { id: string; list?: unknown }
export interface Decks { floor: number; decks: { id: string; name: string; order: string[] }[]; deck_of: Record<string, string> }

const FLOOR = 3, LOOSE = 'loose'
const stem = (id: string) => id.split('-').slice(0, 2).join('-')

function nameOf(strand: string): string {
  if (strand === LOOSE) return 'Loose cards'
  const words = strand.replace(/[-_]/g, ' ').trim()
  return words.slice(0, 1).toUpperCase() + words.slice(1)
}

export function decksOf(open: Card[], sheets: SheetOrder): Decks {
  const byId = new Map<string, string>(), byStem = new Map<string, [id: string, strand: string][]>()
  for (const [strand, ids] of Object.entries(sheets)) for (const id of Array.isArray(ids) ? ids : []) {
    if (!byId.has(id)) byId.set(id, strand)
    byStem.set(stem(id), [...(byStem.get(stem(id)) ?? []), [id, strand]])
  }
  const strandOf = (q: Card): string => {
    if (typeof q.list === 'string' && q.list) return q.list
    const kin = stem(q.id) === q.id ? undefined : byStem.get(stem(q.id))?.find(([id]) => id !== q.id)
    return byId.get(q.id) ?? kin?.[1] ?? LOOSE
  }
  const held = new Map<string, string[]>()
  for (const q of open) held.set(strandOf(q), [...(held.get(strandOf(q)) ?? []), q.id])
  const decks = [...held].map(([id, cards]) => {
    const named = (Object.hasOwn(sheets, id) && Array.isArray(sheets[id]) ? sheets[id] : []).filter((c) => cards.includes(c))
    return { id, name: nameOf(id), order: [...named, ...cards.filter((c) => !named.includes(c))] }
  })
  return { floor: FLOOR, decks, deck_of: Object.fromEntries(decks.flatMap((d) => d.order.map((c) => [c, d.id]))) }
}
