/**
 * Reusable options for the six unpacking questions when the two parties are friends or flirts (Friendcraft, Flirtcraft).
 * Pure data, no duplicate question engine: question labels, ordering and keys stay in UNPACKING_QUESTIONS
 * (unpacking-constants.ts); this file only gives q1, q2 and q3 a relational option set that any surface can pass in.
 * Ticket cmxnpbrwn00ufkv9ncmuythhc (Wendell, chat ruling). Wording is his, word for word.
 *
 * Rules every surface keeps (his ruling): one question at a time, a free-text field on every question, no option
 * pre-selected, responses private to the person who wrote them, and the desire (q1, q2) kept distinct from the
 * present charge (q3). No personal relationship answer or identity lives in this file.
 */
import { UNPACKING_QUESTIONS } from './unpacking-constants'

export interface RelationalOption {
  id: string
  label: string
  /** the gloss after the dash, when his wording has one */
  gloss?: string
  /** an option that opens the free-text field */
  other?: boolean
}

/** Q1, desired experience: multi-select. */
export const RELATIONAL_Q1_OPTIONS: readonly RelationalOption[] = [
  { id: 'playfulness', label: 'Playfulness', gloss: 'laughing, being silly, enjoying each other' },
  { id: 'intimacy', label: 'Intimacy', gloss: 'feeling seen and seeing each other more deeply' },
  { id: 'reconnection', label: 'Reconnection', gloss: 'catching up and rediscovering each other' },
  { id: 'adventure', label: 'Adventure', gloss: 'exploring something new together' },
  { id: 'creative-communion', label: 'Creative communion', gloss: 'sharing our imaginations and inner worlds' },
  { id: 'restoration', label: 'Restoration', gloss: 'relaxing into each other’s presence' },
  { id: 'collaboration', label: 'Collaboration', gloss: 'bringing something into existence together' },
  { id: 'other', label: 'Something else', other: true },
]

/** Q2, desired emotional experience: one per channel, element + satisfied state (the walk's own pairs). */
export const RELATIONAL_Q2_OPTIONS = [
  { id: 'wood-bliss', element: 'Wood', channel: 'joy', state: 'Bliss' },
  { id: 'earth-peace', element: 'Earth', channel: 'neutrality', state: 'Peace' },
  { id: 'water-poignance', element: 'Water', channel: 'sadness', state: 'Poignance' },
  { id: 'metal-excitement', element: 'Metal', channel: 'fear', state: 'Excitement' },
  { id: 'fire-triumph', element: 'Fire', channel: 'anger', state: 'Triumph' },
] as const

export const RELATIONAL_Q2_INTENSITY = ['a little', 'some', 'a lot'] as const

/** Q3, present reality: multi-select. `{visit}` is filled by contextualizeQ3 with the current visit's name. */
export const RELATIONAL_Q3_OPTIONS: readonly RelationalOption[] = [
  { id: 'nourishing', label: 'We have an established, nourishing friendship' },
  { id: 'apart', label: 'We haven’t spent time together in a while' },
  { id: 'distant', label: 'We communicate but rarely see each other' },
  { id: 'affection', label: 'There’s affection that hasn’t found much expression lately' },
  { id: 'more-intimacy', label: 'There’s more intimacy I’d like to explore' },
  { id: 'diverged', label: 'Our lives have moved in different directions' },
  { id: 'unfinished', label: 'There’s unfinished relational business' },
  { id: 'no-plans', label: 'We haven’t established plans for {visit}' },
  { id: 'consumed', label: 'My attention has been consumed by other commitments' },
  { id: 'other', label: 'Something else', other: true },
]

/** Q3's "this trip" line reads the current visit; with no visit named it falls back to "this visit". */
export function contextualizeQ3(visit?: string): RelationalOption[] {
  const name = visit?.trim() || 'this visit'
  return RELATIONAL_Q3_OPTIONS.map((o) => ({ ...o, label: o.label.replace('{visit}', name) }))
}

export interface RelationalQuestion {
  /** key into UNPACKING_QUESTIONS; the label comes from there, never copied */
  key: 'q1' | 'q2' | 'q3'
  label: string
  /** every question carries a free-text field */
  freeText: true
  /** nothing starts selected */
  preselected: readonly string[]
  /** answers stay with the person who wrote them */
  private: true
  /** q1 and q2 are the wish; q3 is what is true now */
  stance: 'desire' | 'present'
}

const STANCE = { q1: 'desire', q2: 'desire', q3: 'present' } as const

export function relationalQuestions(): RelationalQuestion[] {
  return (['q1', 'q2', 'q3'] as const).map((key) => {
    const base = UNPACKING_QUESTIONS.find((q) => q.key === key)!
    return { key, label: base.label, freeText: true, preselected: [], private: true, stance: STANCE[key] }
  })
}
