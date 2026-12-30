/** Navigation only. This signal does not confer a plot, movement receipt, or write authority. */
export const ownedHomesteadPath = '/board/homestead'

export function commonsAdventureScenePath(playtest = false): string {
  const scene = '/live/commons-shared-foundation-001/candidate/first-adventure.html?native=1'
  return playtest ? `${scene}&playtest=1` : scene
}

export function isHomesteadPortalRequest(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const request = value as Record<string, unknown>
  return Object.keys(request).sort().join(',') === 'kind,portal' &&
    request.kind === 'commons-homestead-enter-v1' &&
    request.portal === 'homestead-portal'
}

/** Bind the event to this host's exact native scene, never to another popup/frame. */
export function isHomesteadPortalEvent(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  source: Window | null,
  currentOrigin: string,
  actualScene: string | null,
  expectedScene: string
): boolean {
  return source !== null && event.source === source &&
    (event.origin === 'null' || event.origin === currentOrigin) &&
    actualScene === expectedScene && isHomesteadPortalRequest(event.data)
}
