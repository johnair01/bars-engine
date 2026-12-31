/** An explicitly addressed existing ordinary BAR; never fall through to a new draft. */
export const ordinarySourceId = (game: string): string | undefined => /^bar-native-(c[a-z0-9]{24})$/.exec(game)?.[1]
export const isOrdinarySourceGame = (game: string) => game.startsWith('bar-native-')

// A legacy numeric offer is not a verified physical Homestead bed or landing.
export const HOMESTEAD_PLACEMENT_REFUSAL = 'This scene cannot verify your approach and seed landing yet.'
export const isHomesteadPlacementOffer = (move: { id: string }) =>
  move.id === 'till' || move.id === 'plant' || move.id.startsWith('plant:')

/** Keep the scene receiver aligned with its projection; never renumber remaining offers. */
export function requestsHiddenHomesteadPlacement(say: string, moves: { id: string; n: number }[]) {
  const request = say.trim()
  if (/^(?:till|plant)(?:$|[\s:.)\-–—])/i.test(request)) return true
  const numbered = /^(\d+)(?=$|[\s:.)\-–—])/.exec(request)
  return !!numbered && moves.some(m => isHomesteadPlacementOffer(m) && m.n === Number(numbered[1]))
}
