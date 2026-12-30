/**
 * The chat-played loop's card surface (Living Binding "The Interface Leads the Chat",
 * record living-binding-interface-driven-continuation-001; cardless host ruling
 * living-binding-cardless-host-fallback-ruling-001).
 *
 * One engine, one state: the card is a view of PlayAnswer from play.ts, and every pick still goes through
 * play_say / playSayStored with the digest of the state the player saw. The MCP App page draws it beside the chat;
 * the durable /board/play/<game> page draws the same view from the same private row for a client that prints no card.
 */
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { BOARD_ORIGIN } from '@/lib/board/look-app/view'
import type { PlayAnswer, PlayMove } from './play'

export const PLAY_CARD_URI = 'ui://council-board/play-card.html'

/** The card's page and what the host's sandbox must let it load: the board's origin and the card's three fonts. */
export const PLAY_CARD_META = {
  ui: {
    csp: {
      resourceDomains: [BOARD_ORIGIN, 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
      connectDomains: [],
    },
    prefersBorder: false,
  },
}

export const PLAY_RESOURCE = {
  uri: PLAY_CARD_URI,
  name: 'play-card',
  title: 'BAR play card',
  description: 'A player\'s private BAR in chat as a card: its exact state text, the legal moves, and the digest the pick answers.',
  mimeType: RESOURCE_MIME_TYPE,
  _meta: PLAY_CARD_META,
}

/** The durable, authenticated page for the same card (no card host needed). */
export const playLink = (game: string, origin = BOARD_ORIGIN) => `${origin}/board/play/${encodeURIComponent(game)}`

export interface PlayCardView {
  kind: 'play-card'
  game: string
  phase: PlayAnswer['phase']
  digest: string
  moves: PlayMove[]
  text: string
  refused: string | null
  link: string
}

/** The card's data: the same moves, digest and exact text the tool answers, plus the durable page link. */
export function playCardView(answer: PlayAnswer, origin = BOARD_ORIGIN): PlayCardView {
  return {
    kind: 'play-card',
    game: answer.game,
    phase: answer.phase,
    digest: answer.digest,
    moves: answer.moves,
    text: answer.text,
    refused: answer.refused ?? null,
    link: playLink(answer.game, origin),
  }
}
