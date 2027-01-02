/**
 * Where a player goes when they come to the Commons. Wendell, 2026-12-30: "the first thing you make is your character";
 * goal line approved 2027-01-01 (record commons-character-port-ouroboros-approval-001): a player with no character makes
 * one in character-creator-room-001 before seeing the village, and a returning player enters as that character.
 *
 * One rule for both doors: /commons and the signed-in village at /board/creations/commons.
 */
export const VILLAGE = '/board/creations/commons'
export const CREATOR = '/commons/play/character-creator-room-001'

/** The creator room walks out to `return` with these on the address (public/foundry/creator-room/room.js). */
const CARRIED = ['char', 'mesh', 'name', 'phys', 'shoe', 'skin'] as const

export type Arrival = {
  signedIn: boolean
  hasCharacter: boolean
  /** The query the player arrived with, as the page received it. */
  query: Record<string, string | string[] | undefined>
  /** Which door they came through. */
  door: 'commons' | 'village'
}

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined)

/** The character the creator just handed over, if the player walked straight out of it. */
function carried(query: Arrival['query']): URLSearchParams {
  const out = new URLSearchParams()
  for (const k of CARRIED) { const v = one(query[k]); if (v && v.length < 300) out.set(k, v) }
  return out
}

const creatorTo = (back: string) => `${CREATOR}?${new URLSearchParams({ return: back })}`

/** Where to send them, or null to let the village page draw. */
export function entryFor({ signedIn, hasCharacter, query, door }: Arrival): string | null {
  const made = carried(query)
  // Straight out of the creator: the save may still be on its way, so trust the character they carry.
  const justMade = made.has('char')
  if (!signedIn) {
    // A guest makes their character first; it waits on the device and moves to the account at sign-in (ExhibitHost).
    if (justMade) return `/login?${new URLSearchParams({ returnTo: door === 'village' ? VILLAGE : '/commons' })}`
    return creatorTo('/commons')
  }
  if (!hasCharacter && !justMade) return creatorTo(door === 'village' ? VILLAGE : '/commons')
  if (door === 'commons') return made.size ? `${VILLAGE}?${made}` : VILLAGE
  return null
}
