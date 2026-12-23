/**
 * Shaped book quests and the rule that picks each quest's giver.
 *
 * Source: Mastering the Game of Allyship, Appendix B, parsed with no model call by scripts/books/parse_appendix_b.py
 * into mtgoa-appendix-b.json. Book fields are the book's text, unaltered.
 *
 * Giver rule (Wendell, board row bqp-giver-look-3, answer A, 2026-11-30): the AQAL quadrant a quest foregrounds picks
 * who gives it. I and It quests change the one who does them, so a teacher who walked the quest gives them. A We quest
 * reaches another person, so a spirit who needs it gives it, standing for the person reached. An Its quest comes from a
 * place, or the sect, that lacks a condition. The reach rule (a person, a date, a cost) binds only We and Its.
 *
 * The quadrant tags in the JSON are an agent's reading (`reading: "agent"`), not his ruling.
 */
import data from './mtgoa-appendix-b.json'

export type Quadrant = 'I' | 'It' | 'We' | 'Its'
export type GiverKind = 'teacher' | 'spirit-needer' | 'place-needer'

export interface ShapedQuest {
  id: string
  kind: 'quest'
  number: number
  title: string
  chapter: string
  daemons: string
  domain: string
  length: string
  shadowRunning: string
  gift: string
  tasks: string[]
  capture: string | null
  foregroundedQuadrants: Quadrant[]
  quadrantReason: string
  reading: 'agent' | 'ruled'
  channel: string | null
}

export interface CampaignWeek {
  week: number
  name: string
  task: string
}

export interface ShapedCampaign {
  id: string
  kind: 'campaign'
  title: string
  domain: string
  daemons: string
  length: string
  company: string
  whatItBuilds: string
  weeks: CampaignWeek[]
  runWith: string
  foregroundedQuadrants: Quadrant[]
  quadrantReason: string
  reading: 'agent' | 'ruled'
  channel: string | null
}

export type BookQuest = ShapedQuest | ShapedCampaign

export const APPENDIX_B = data as unknown as {
  book: string
  source: string
  parsedBy: string
  quadrantNote: string
  quests: BookQuest[]
}

/** The quadrant a quest foregrounds first is the one that picks its giver. */
export function giverFor(quadrants: Quadrant[]): GiverKind {
  const q = quadrants[0]
  if (q === 'We') return 'spirit-needer'
  if (q === 'Its') return 'place-needer'
  return 'teacher'
}

/** The book's quest rule (ch3: a person, a date, a cost) binds lower-quadrant quests only. */
export function reachRuleBinds(quadrants: Quadrant[]): boolean {
  return quadrants[0] === 'We' || quadrants[0] === 'Its'
}

export function bookQuest(id: string): BookQuest | undefined {
  return APPENDIX_B.quests.find((q) => q.id === id)
}
