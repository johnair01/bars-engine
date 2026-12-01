/**
 * The Calrunian translation grammar for book quests.
 * Spec: .specify/specs/elder-book-quest/translation-grammar.md (rules R1 to R9).
 *
 * A book quest becomes one card of five slots: sign, call, act, return, keep. The cards are data
 * (translations.json); this file holds the shape and `lintCard`, which fails any card that breaks a rule.
 * No model call at request time.
 */
import data from './translations.json'

export type KeepSlot = { barTitle: string; achievement: string; line: string }
export type CalrunianCard = {
  source: { book?: string; title?: string; appendixB?: string }
  sign: string
  call: string[]
  act: string
  return: string[]
  keep: KeepSlot
}

export const cards = data.cards as Record<string, CalrunianCard>
export const cardStatus = data.status

/** Book words that mark clunky translation (R2, R7). Whole words, any case. */
export const BANNED_WORDS = [
  'reflect', 'reflection', 'journal', 'document', 'identify', 'explore', 'utilize', 'leverage', 'facilitate',
  'unconscious', 'journey', 'insight', 'insights', 'mindset', 'growth', 'practice', 'exercise',
]
/** Elders and cards never use face names or "game master" (Wendell, 2026-11-26). */
export const FACE_WORDS = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage', 'game master']
/** Vague openers Wendell struck (2026-11-30, article rule). */
export const VAGUE_PHRASES = ['a rule', 'a synthesis', 'a floor', 'a tidy whole']
/** The act must name something the player can see or do (R4): a number, a time, a place, a body part or an object. */
const REFERENT =
  /\b(\d+|one|two|three|five|ten|thirty|minute|minutes|second|seconds|hour|week|day|today|tonight|court|gate|door|room|page|paper|ledger|feet|steps|hand|hands|voice|aloud|word|sentence|question|name)\b/i

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean)
const MAX_LINE = 11 // "under twelve words" (FR-008)
const MAX_ACT = 16

export function lintCard(id: string, card: CalrunianCard): string[] {
  const bad: string[] = []
  const lines: [string, string][] = [
    ...card.call.map((l, i): [string, string] => [`call[${i}]`, l]),
    ['act', card.act],
    ...card.return.map((l, i): [string, string] => [`return[${i}]`, l]),
    ['keep.line', card.keep.line],
  ]
  if (card.call.length < 2 || card.call.length > 3) bad.push(`${id}: call needs two or three lines`)
  if (card.return.length < 1 || card.return.length > 2) bad.push(`${id}: return needs one or two lines`)
  if (words(card.sign).length > 4) bad.push(`${id}: sign is over four words`)
  if (!/[a-z]/i.test(card.keep.achievement) || words(card.keep.achievement).length > 3)
    bad.push(`${id}: achievement is one to three words`)
  for (const [slot, text] of lines) {
    const limit = slot === 'act' ? MAX_ACT : MAX_LINE + (slot === 'keep.line' ? 4 : 0)
    if (words(text).length > limit) bad.push(`${id} ${slot}: over ${limit} words`)
    for (const w of [...BANNED_WORDS, ...FACE_WORDS])
      if (new RegExp(`\\b${w}\\b`, 'i').test(text)) bad.push(`${id} ${slot}: book or face word "${w}"`)
    for (const p of VAGUE_PHRASES) if (text.toLowerCase().includes(p)) bad.push(`${id} ${slot}: vague phrase "${p}"`)
    if (/\bnot\b[^.]*\bbut\b/i.test(text)) bad.push(`${id} ${slot}: not-but pairing`)
    if (/\band\.?$/i.test(text.trim())) bad.push(`${id} ${slot}: trailing and`)
    if (slot !== 'keep.line' && /\?$/.test(text) && /\b(who are you|how do you feel|what do you feel)\b/i.test(text))
      bad.push(`${id} ${slot}: asks who or how the player is`)
  }
  for (const w of [...BANNED_WORDS, ...FACE_WORDS])
    if (new RegExp(`\\b${w}\\b`, 'i').test(card.sign)) bad.push(`${id} sign: book or face word "${w}"`)
  if (!REFERENT.test(card.act)) bad.push(`${id} act: names nothing the player can see or do`)
  // R5: the card answers "not capable, not ready, not good enough" by structure: a small act, nothing to prepare, any report counts.
  if (!/\b(any|one|first|plenty|enough|nothing)\b/i.test([...card.call, ...card.return].join(' ')))
    bad.push(`${id}: no line sizes the act down or says any report counts`)
  return bad
}

export function cardFor(id: string): CalrunianCard | null {
  return cards[id] ?? null
}
