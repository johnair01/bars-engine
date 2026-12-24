import { boardOwnerId } from '@/lib/board/owner'
import { chatVia } from '@/lib/board/author'
import { readState, signState } from './view'

/**
 * Who may save an answer of his through the board MCP, and on what proof. Two ways in, both under the board owner's
 * own OAuth sign-in; an agent token, a lane token, another player and a read-only grant are refused:
 *   a press on the card: show_look and deal_deck hand the card page a signed press seal per look in `_meta`, which a
 *     host gives the app and keeps out of the model's context; answer_look takes it back.
 *   a ruling in chat: `artifactShown: true` and `quotedAuthority` (his exact words), with `via: chat:<client>`.
 * `artifactShown` is the caller's attestation: the server cannot see his screen. It is saved beside his words.
 */
export type Signer = { via: string; playerId?: string; clientId?: string; scope?: string }

export const isOwnerSignIn = (who: Signer): boolean =>
  who.via === 'oauth' && who.scope === 'council' && !!who.playerId && who.playerId === boardOwnerId()

export const ownerRefusal = (tool: string, who: Signer): string => `${tool}: an answer is the board owner's own. `
  + 'Only his own sign-in saves one; this caller is '
  + (who.via === 'oauth' ? `player ${who.playerId}` : 'an agent token') + '. Ask him to tap it on the board.'

export const QUOTE_MAX = 2000

/** The proof a chat ruling carries, and the fields saved with the answer. */
export type ChatRuling = { via: string; quotedAuthority: string; artifactShown: true }

export function chatRuling(args: Record<string, unknown>, who: Signer, lane?: string): ChatRuling | { error: string } {
  if (args.artifactShown !== true)
    return { error: 'artifactShown must be true: draw the card with show_look so he sees it before he rules' }
  const quotedAuthority = typeof args.quotedAuthority === 'string' ? args.quotedAuthority.trim() : ''
  if (!quotedAuthority || quotedAuthority.length > QUOTE_MAX)
    return { error: `quotedAuthority is needed: his exact words authorizing this ruling, up to ${QUOTE_MAX} characters` }
  const via = args.via === undefined ? chatVia(who.clientId ?? '', lane) : typeof args.via === 'string' ? args.via.trim() : ''
  if (!/^chat:\S/.test(via) || via.length > 200) return { error: 'via is chat:<client>' }
  return { via, quotedAuthority, artifactShown: true }
}

/** The `_meta` key that carries the press seals to the card. */
export const PRESS_META = 'council-board/press'
const PRESS_TTL_MS = 7 * 24 * 60 * 60 * 1000

export function pressSeals(ids: string[], who: Signer, secret: string): Record<string, string> {
  if (!isOwnerSignIn(who) || !secret) return {}
  return Object.fromEntries(ids.map((id) => [id, signState({ t: 'press', id, p: who.playerId }, secret, Date.now(), PRESS_TTL_MS)]))
}

export function pressHolds(seal: unknown, id: string, who: Signer, secret: string): boolean {
  const s = secret ? readState(seal, secret) : null
  return !!s && s.t === 'press' && s.id === id && s.p === who.playerId
}
