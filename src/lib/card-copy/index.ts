/**
 * The wording of the cards behind the two published card pages, and the private BAR a player keeps for each card they
 * open (Wendell, 2026-12-24: "Those should be saved as bars in the players account anyway").
 */
import { db } from '@/lib/db'
import { FACES } from '@/lib/self-allyship/oracle'
import deckJson from '../../../public/allyship-deck/allyship-deck.json'
import neutralJson from '@/lib/ucg/data/neutral-operations.json'
import dialectsJson from '@/lib/ucg/data/dialects.json'
import { type Deck, type Dialect, type NeutralOps, buildAtlas, resolve } from '@/lib/ucg/core'

export const CARD_SETS = ['oracle', 'ucg'] as const
export type CardSet = (typeof CARD_SETS)[number]

export interface CardCopy {
  title: string
  description: string
  /** What the page draws. */
  body: Record<string, unknown>
}

const dialects = (dialectsJson as unknown as { dialects: Dialect[] }).dialects

export function cardCopy(set: CardSet, cardId: string): CardCopy | null {
  if (set === 'oracle') {
    const f = FACES.find((x) => x.id === cardId)
    if (!f) return null
    return { title: f.title, description: `${f.invocation}\n\nDone when: ${f.done}`, body: { title: f.title, invocation: f.invocation, done: f.done } }
  }
  const rows = buildAtlas(deckJson as unknown as Deck, neutralJson as unknown as NeutralOps)
  const row = rows.find((r) => r.sourceId === cardId)
  if (!row) return null
  const title = row.authored.title || row.neutral.title
  return {
    title,
    description: [row.authored.primaryQuestion || row.neutral.prompt, row.authored.action].filter(Boolean).join('\n\n'),
    body: {
      neutral: { title: row.neutral.title, prompt: row.neutral.prompt },
      dialects: Object.fromEntries(dialects.map((d) => [d.id, resolve(rows, dialects, d.id, cardId)])),
    },
  }
}

/** One BAR per player per card: opening the card again returns the same one. Private, and not placed in the Hand. */
export async function keepCardBar(playerId: string, set: CardSet, cardId: string, copy: CardCopy): Promise<string> {
  const rootId = `card_${set}_${cardId}`
  const have = await db.customBar.findFirst({ where: { creatorId: playerId, rootId }, select: { id: true } })
  if (have) return have.id
  const bar = await db.customBar.create({
    data: {
      creatorId: playerId, claimedById: playerId, title: copy.title, description: copy.description,
      type: 'bar', visibility: 'private', status: 'active', inputs: '[]', rootId,
      agentMetadata: JSON.stringify({ source: 'card-copy', set, cardId }),
    },
    select: { id: true },
  })
  return bar.id
}
