/**
 * The Calrunian translation grammar for book quests.
 * Spec: .specify/specs/elder-book-quest/translation-grammar.md (rules R1 to R9).
 *
 * A book quest becomes one card: a sign, the five moves in order (Wake Up, Open Up, Clean Up, Grow Up, Show Up), a return and a keep. The cards are data
 * (translations.json); this file holds the shape and `lintCard`, which fails any card that breaks a rule.
 * No model call at request time.
 */
import data from './translations.json'

export type KeepSlot = { barTitle: string; achievement: string; line: string }
export type Moves = { wakeUp: string[]; openUp: string[]; cleanUp: string[]; growUp: string[]; showUp: string[] }
export type CalrunianCard = {
  /** Internal only: which book quest this card translates. The player never sees it (R8). */
  source: { book?: string; title?: string; appendixB?: string }
  sign: string
  moves: Moves
  return: string[]
  keep: KeepSlot
}

export const cards = data.cards as Record<string, CalrunianCard>
export const cardStatus = data.status

/** Book voice that marks a clunky translation (R2, R7). Whole words, any case. */
export const BANNED_WORDS = [
  'reflect', 'reflection', 'journal', 'document', 'identify', 'explore', 'utilize', 'leverage', 'facilitate',
  'unconscious', 'journey', 'insight', 'insights', 'mindset', 'growth', 'exercise',
]
/** The player has already chosen to learn; the card never points back to the book it came from (R8). */
export const BOOK_WORDS = ['book', 'books', 'chapter', 'appendix', 'author', 'wilber', 'quest book']
/** Elders and cards never use face names or "game master" (Wendell, 2026-11-26). */
export const FACE_WORDS = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage', 'game master']
/** Vague openers Wendell struck (2026-11-30, article rule). */
export const VAGUE_PHRASES = ['a rule', 'a synthesis', 'a floor', 'a tidy whole']
/** The act must name something the player can see or do (R4): a number, a time, a place, a body part or an object. */
const REFERENT =
  /\b(\d+|one|two|three|five|ten|thirty|minute|minutes|second|seconds|hour|week|day|today|tonight|court|gate|door|room|page|paper|ledger|feet|steps|hand|hands|voice|aloud|word|sentence|question|name)\b/i
/** Clean Up must size the act down or say any attempt counts (R5). */
const SIZES_DOWN = /\b(any|one|first|plenty|enough|need no|need not|nothing)\b/i

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean)
const MAX_LINE = 11 // "under twelve words" (FR-008)
const MAX_ACT = 16

export function lintCard(id: string, card: CalrunianCard): string[] {
  const bad: string[] = []
  const m = card.moves
  const lines: [string, string][] = []
  const add = (slot: string, arr: string[]) => arr.forEach((l, i) => lines.push([`${slot}[${i}]`, l]))
  add('wakeUp', m.wakeUp)
  add('openUp', m.openUp)
  add('cleanUp', m.cleanUp)
  add('growUp', m.growUp)
  add('showUp', m.showUp)
  add('return', card.return)
  lines.push(['keep.line', card.keep.line])
  const size = (slot: string, arr: string[], lo: number, hi: number) => {
    if (arr.length < lo || arr.length > hi) bad.push(`${id}: ${slot} needs ${lo} to ${hi} lines`)
  }
  size('wakeUp', m.wakeUp, 2, 2)
  size('openUp', m.openUp, 1, 2)
  size('cleanUp', m.cleanUp, 2, 2)
  size('growUp', m.growUp, 2, 2)
  size('showUp', m.showUp, 1, 1)
  size('return', card.return, 1, 2)
  if (words(card.sign).length > 4) bad.push(`${id}: sign is over four words`)
  if (words(card.keep.achievement).length < 1 || words(card.keep.achievement).length > 3)
    bad.push(`${id}: achievement is one to three words`)
  if (m.growUp[1] && !/^Elders say:/.test(m.growUp[1])) bad.push(`${id}: growUp's second line is the Elders' advice and starts "Elders say:"`)
  if (m.wakeUp[0] && !/^You chose to learn/.test(m.wakeUp[0]))
    bad.push(`${id}: wakeUp opens by naming the player's own choice ("You chose to learn ...")`)
  for (const [slot, text] of lines) {
    const limit = slot.startsWith('showUp') ? MAX_ACT : MAX_LINE + (slot === 'keep.line' ? 4 : 0)
    if (words(text).length > limit) bad.push(`${id} ${slot}: over ${limit} words`)
    for (const w of [...BANNED_WORDS, ...FACE_WORDS, ...BOOK_WORDS])
      if (new RegExp(`\\b${w}\\b`, 'i').test(text)) bad.push(`${id} ${slot}: book, face or clunky word "${w}"`)
    for (const p of VAGUE_PHRASES) if (text.toLowerCase().includes(p)) bad.push(`${id} ${slot}: vague phrase "${p}"`)
    if (/\bnot\b[^.]*\bbut\b/i.test(text)) bad.push(`${id} ${slot}: not-but pairing`)
    if (/\band\.?$/i.test(text.trim())) bad.push(`${id} ${slot}: trailing and`)
    if (/\b(who are you|how do you feel|what do you feel)\b/i.test(text)) bad.push(`${id} ${slot}: asks who or how the player is`)
  }
  for (const w of [...BANNED_WORDS, ...FACE_WORDS, ...BOOK_WORDS])
    if (new RegExp(`\\b${w}\\b`, 'i').test(card.sign)) bad.push(`${id} sign: book, face or clunky word "${w}"`)
  if (!REFERENT.test(m.showUp[0] ?? '')) bad.push(`${id} showUp: names nothing the player can see or do`)
  // R5: Clean Up answers "not capable, not ready, not good enough" by structure; the return says any report counts.
  if (!SIZES_DOWN.test(m.cleanUp.join(' '))) bad.push(`${id}: cleanUp does not size the move down`)
  if (!/\b(any|one|plenty)\b/i.test(card.return.join(' '))) bad.push(`${id}: return does not say any report counts`)
  return bad
}

export function cardFor(id: string): CalrunianCard | null {
  return cards[id] ?? null
}
