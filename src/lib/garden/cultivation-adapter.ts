/**
 * Garden adapter for the shared BAR cultivation contract (src/lib/cultivation/contract).
 * Turns a cultivation session's plant and its tend q2 / q4 picks into the input `writePlantTriadToBar` takes, and reads
 * a planted BAR's stored triad back as elements. Pure: no database, so it tests without one.
 */
import { elementDef, elementOfFeeling, type CultivationSession, type Element } from '../cultivation/contract'
import { EA_SEP } from './plant'

export interface PlantTriadInput {
  experienceIntent: string
  dissatisfaction: string[]
  satisfaction: string[]
}

/** The planting input for a session, or null when q1, q2 or q4 are not yet answered (plantBarToGarden requires all three). */
export function plantTriadFromSession(s: CultivationSession): PlantTriadInput | null {
  const intent = s.authored.desiredCreation?.trim()
  const now = s.authored.currentDissatisfactions ?? []
  const want = s.authored.desiredSatisfactions ?? []
  if (s.derived.phase === 'seed' || !intent || !now.length || !want.length) return null
  return {
    experienceIntent: intent,
    dissatisfaction: now.map((el) => elementDef(el).dissatisfied.name),
    satisfaction: want.map((el) => elementDef(el).satisfied.name),
  }
}

/** Elements named by a stored triad string (the ' | '-joined value on a planted BAR). Words no element claims are dropped. */
export function elementsFromStored(stored: string | null | undefined, state: 'satisfied' | 'dissatisfied'): Element[] {
  if (!stored) return []
  const out: Element[] = []
  for (const w of stored.split(EA_SEP)) {
    const el = elementOfFeeling(w, state)
    if (el && !out.includes(el)) out.push(el)
  }
  return out
}
