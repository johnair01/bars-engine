/**
 * Lantern adapter for the shared BAR cultivation contract (src/lib/cultivation/contract).
 * Reads the two feeling hands `unpackRead` pencils from a player's text as contract elements, and renders a session's
 * feelings as the sentence the lantern table would hear. Pure: no language model, no database.
 */
import { elementOfFeeling, elementDef, type CultivationSession, type Element } from '../cultivation/contract'
import { FEEL_NOW, FEEL_WANT, type UnpackRead } from './unpack-read'

/** The elements q4 (feel_now) and q2 (feel_want) name, in the order the read gave them, no repeats. */
export function elementsFromRead(r: Pick<UnpackRead, 'feel_now' | 'feel_want'>): { current: Element[]; desired: Element[] } {
  const pick = (ws: string[], state: 'satisfied' | 'dissatisfied') =>
    ws.map((w) => elementOfFeeling(w, state)).filter((e, i, a): e is Element => !!e && a.indexOf(e) === i)
  return { current: pick(r.feel_now, 'dissatisfied'), desired: pick(r.feel_want, 'satisfied') }
}

/** A line of the player's feelings in the lantern's own words, built from the session's picks. */
export function lanternSentence(s: CultivationSession): string {
  const first = (el: Element, state: 'satisfied' | 'dissatisfied') => (state === 'satisfied' ? FEEL_WANT : FEEL_NOW)[el][0] ?? elementDef(el)[state].name.toLowerCase()
  const now = (s.authored.currentDissatisfactions ?? []).map((e) => first(e, 'dissatisfied'))
  const want = (s.authored.desiredSatisfactions ?? []).map((e) => first(e, 'satisfied'))
  return `I feel ${now.join(' and ')}, and I want to feel ${want.join(' and ')}.`
}
