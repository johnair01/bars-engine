/**
 * The second half of the voice contract: how a resident asks for help, how the pole they stand on changes their speech, and
 * how a day's farm work changes them. Wendell, 2026-12-27: "part of the voice contract for characters is how they ask for
 * help how their polarities shift their speech and how their work affects their character. Everyone of the villagers has
 * their own farm too that they are progressing and they can make bids to other villagers and players for help".
 *
 * His: the four things named above. The session's design: the crops, the two rings of who needs what, and every line.
 * Held by voices.json under each voice's `life`. src/lib/keepers/village.ts runs the farms and the bids.
 */
import { hasHabit, lineFaults, type Voice } from './voices'

/** What a good or a poor day at the farm makes a person do. Each one is a rule in village.ts, so work changes acts as well as words. */
export const EFFECTS = ['gives-more', 'keeps-back', 'asks-sooner', 'works-alone'] as const
export type Effect = (typeof EFFECTS)[number]
export type Life = {
  /** `tells` is what they say to somebody new: what they grow, what they want, and what they lack. */
  farm: { grows: string; goal: string; needs: string; grower: string; tells: string }
  asks: {
    manner: string
    /** How often they ask the same person. The Joiner asks once. */
    times: number
    /** What they say to the neighbour who grows it, or `silent`: why they will not ask that neighbour at all. */
    neighbour?: string; silent?: string
    player: string; again?: string
    /** What they say to a no, to help, and when they had to manage without. */
    refused: string; helped: string; alone: string
  }
  answers: { yes: string; no: string }
  /** `over` is the pole held too hard, `whole` is both poles heard. `sign` is what one has and the other must not. */
  leans: { polarity: string; pole: string; over: Said & { sign: string; longest?: number }; whole: Said & { sign: string } }
  work: { good: Said & { does: Effect }; poor: Said & { does: Effect } }
  /** What they say about the finished thing, with help and without. */
  ends: { helped: string; alone: string }
}
/** `more` is the second line, for the next day. `gives` marks a `line` that hands the player some of the crop, so it is said only when there is some. */
export type Said = { line: string; more: string; gives?: boolean }
/** A no is an answer. These are ways of making somebody pay for one. */
const BLAME = /\b(you owe|after all i|i thought you|disappointed|shame on|never mind then|some neighbour)\b/i
const NEEDED = 0.75

export function lifeLines(l: Life): [string, string][] {
  const a = l.asks
  return ([['asks.neighbour', a.neighbour], ['asks.player', a.player], ['asks.again', a.again], ['asks.refused', a.refused], ['asks.helped', a.helped], ['asks.alone', a.alone], ['answers.yes', l.answers.yes], ['answers.no', l.answers.no],
    ['leans.over', l.leans.over.line], ['leans.whole', l.leans.whole.line], ['work.good', l.work.good.line], ['work.poor', l.work.poor.line],
    ['farm.tells', l.farm.tells], ['leans.over.more', l.leans.over.more], ['leans.whole.more', l.leans.whole.more], ['work.good.more', l.work.good.more], ['work.poor.more', l.work.poor.more], ['ends.helped', l.ends?.helped], ['ends.alone', l.ends?.alone]] as [string, string | undefined][]).filter((x): x is [string, string] => !!x[1])
}

/** What is missing or wrong in one resident's life. `all` is every resident, so a crop can be traced to who grows it. */
export function checkLife(v: Omit<Voice, 'life'> & { life?: Life }, all: Record<string, { life?: Life }>): string[] {
  const l = v.life, bad: string[] = [], n = v.name
  if (!l) return [`${n} has no farm and no way of asking for help`]
  const a = l.asks, lines = lifeLines(l)
  for (const [k, line] of lines) bad.push(...lineFaults(v as Voice, line).map(f => `${k}: ${f}`))
  const plain = lines.filter(([, x]) => !hasHabit(v as Voice, x))
  if (1 - plain.length / lines.length < NEEDED) bad.push(`${plain.length} of ${lines.length} lines could be anybody's and not ${n}'s, e.g. "${plain[0][1]}"`)
  if (all[l.farm.grower]?.life?.farm.grows !== l.farm.needs) bad.push(`${n} needs ${l.farm.needs} and ${l.farm.grower} does not grow it`)
  if (l.farm.grower === v.id) bad.push(`${n} needs nothing from anybody`)
  if (!a.neighbour === !a.silent) bad.push(`${n} either asks the neighbour or has a reason not to`)
  if (!a.player.toLowerCase().includes(l.farm.needs)) bad.push(`${n} asks a player for help and never says what for`)
  if (a.neighbour && !new RegExp(`\\b(${l.farm.needs}|${l.farm.needs.replace(/s$/, '')})\\b`, 'i').test(a.neighbour)) bad.push(`${n} asks a neighbour for help and never says what for`)
  if ((a.times > 1) !== !!a.again) bad.push(`${n} asks ${a.times} times and ${a.again ? 'has' : 'has no'} words for the second`)
  if (a.again === a.player) bad.push(`${n} asks twice in the same words`)
  if (BLAME.test(a.refused)) bad.push(`${n} makes somebody pay for saying no: "${a.refused}"`)
  const { over, whole } = l.leans, has = (s: string, line: string) => new RegExp(s, 'i').test(line)
  for (const [k, x] of [['over', over], ['whole', whole], ['good', l.work.good], ['poor', l.work.poor]] as const) if (!x.more || x.more === x.line) bad.push(`${n} has no second line for ${k}`)
  if (!l.farm.tells?.toLowerCase().includes(l.farm.needs.replace(/s$/, ''))) bad.push(`${n} never tells a newcomer what they lack`)
  if (!l.ends?.helped || !l.ends.alone || l.ends.helped === l.ends.alone) bad.push(`${n} says the same thing whether or not anybody helped`)
  if ([over.more, whole.more].some((x, i) => !has(i ? whole.sign : over.sign, x) || has(i ? over.sign : whole.sign, x))) bad.push(`${n}'s second lines do not hold the shift across ${l.leans.polarity}`)
  if (!has(over.sign, over.line) || has(over.sign, whole.line) || !has(whole.sign, whole.line) || has(whole.sign, over.line)) bad.push(`${n} sounds the same on both sides of ${l.leans.polarity}`)
  if (over.longest) bad.push(...lineFaults({ ...(v as Voice), longest: over.longest }, over.line).map(f => `leans.over: ${f}`))
  if (l.work.good.does === l.work.poor.does) bad.push(`a good day and a poor day leave ${n} doing the same thing`)
  return bad
}
