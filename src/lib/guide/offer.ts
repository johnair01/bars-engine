/**
 * What a game master may offer a player: three to five options from its own dominion, and never the player's own goal
 * (Wendell, 2026-12-26, records mcp-guides-players-goal-ruling-001 and game-master-dominion-002).
 *
 * The 24 dominions are data/game-master-dominion.json, held to backend/app/contracts/dominion.py. The cards are the
 * allyship deck's, five to a dominion, one for each basic move. Pure: reads two files, writes nothing.
 *
 * Card titles are left out on purpose: many open with "The" and name a thing the player has not shown.
 */
import board from '../../../data/game-master-dominion.json'
import deck from '../../../public/allyship-deck/allyship-deck.json'

export const FACES = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const
export const DOMAINS = ['GATHERING_RESOURCES', 'RAISE_AWARENESS', 'DIRECT_ACTION', 'SKILLFUL_ORGANIZING'] as const
export const SIDES = ['inner', 'outer'] as const
export type Face = (typeof FACES)[number]
export type Domain = (typeof DOMAINS)[number]
export type Side = (typeof SIDES)[number]

const DOMAIN_NAME: Record<Domain, string> = {
  GATHERING_RESOURCES: 'Gather Resources', RAISE_AWARENESS: 'Raise Awareness',
  DIRECT_ACTION: 'Direct Action', SKILLFUL_ORGANIZING: 'Skillful Organizing',
}
const DOMAIN_CODE: Record<Domain, string> = {
  GATHERING_RESOURCES: 'GR', RAISE_AWARENESS: 'RA', DIRECT_ACTION: 'DA', SKILLFUL_ORGANIZING: 'SO',
}
const MOVES = [['WAKE', 'Wake Up'], ['OPEN', 'Open Up'], ['CLEAN', 'Clean Up'], ['GROW', 'Grow Up'], ['SHOW', 'Show Up']] as const

interface Card { id: string; primaryQuestion?: string; campaignQuestion?: string }
const CARDS = new Map((deck.cards as Card[]).map((c) => [c.id, c]))
const LINES = new Map(board.dominions.map((d) => [`${d.face}/${d.domain}`, d.offer]))

const GOAL_RULE = 'The player\'s own goal is theirs: ask what it is, keep their words, and never offer or rank one. Leaving is fine; ask what would make the game better.'

export interface Option { pick: string; says: string }
export interface Offer { gameMaster: Face; domain?: Domain; side?: Side; options: Option[]; then: string; rule: string }

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v)

/** With a game master alone: its four domains. With a domain too: that dominion's five questions, inner or outer. */
export function gameMasterOffer(args: Record<string, unknown>): Offer | { error: string } {
  const extra = Object.keys(args).filter((k) => !['gameMaster', 'domain', 'side'].includes(k))
  if (extra.length) return { error: `game_master_offer takes gameMaster, domain and side, not ${extra.join(', ')}. ${GOAL_RULE}` }
  const { gameMaster, domain, side = 'inner' } = args
  if (!oneOf(FACES, gameMaster)) return { error: `gameMaster is one of ${FACES.join(', ')}` }
  if (domain === undefined) {
    return {
      gameMaster, rule: GOAL_RULE,
      options: DOMAINS.map((d) => ({ pick: d, says: `${DOMAIN_NAME[d]}: ${LINES.get(`${gameMaster}/${d}`)}.` })),
      then: 'Show these four in this game master\'s voice. When the player picks one, call again with that domain, and side: inner if it is about them, outer if it is about someone or something they are helping.',
    }
  }
  if (!oneOf(DOMAINS, domain)) return { error: `domain is one of ${DOMAINS.join(', ')}` }
  if (!oneOf(SIDES, side)) return { error: 'side is inner or outer' }
  const options = MOVES.flatMap(([code, name]) => {
    const card = CARDS.get(`${code}-${DOMAIN_CODE[domain]}-${gameMaster.toUpperCase()}`)
    const asks = side === 'inner' ? card?.primaryQuestion : card?.campaignQuestion
    return card && asks ? [{ pick: card.id, says: `${name}: ${asks}` }] : []
  })
  if (options.length < 3) return { error: `${gameMaster} has ${options.length} written cards in ${domain}; an offer needs three` }
  return {
    gameMaster, domain, side, options, rule: GOAL_RULE,
    then: 'Show three to five of these and let the player pick one. If none fits, ask what is missing, or offer another domain.',
  }
}

export const GAME_MASTER_OFFER_TOOL = {
  name: 'game_master_offer',
  title: 'What a game master can offer',
  description: 'For a new player, or anyone who asks how to help: what one game master may offer from its own dominion. '
    + 'gameMaster alone answers its four allyship domains; with domain, that dominion\'s five questions, one for each basic move. Read only.',
  inputSchema: {
    type: 'object',
    properties: {
      gameMaster: { type: 'string', enum: [...FACES] },
      domain: { type: 'string', enum: [...DOMAINS] },
      side: { type: 'string', enum: [...SIDES], description: 'inner (default): about the player. outer: about who or what they are helping.' },
    },
    required: ['gameMaster'],
  },
  annotations: { readOnlyHint: true },
}
