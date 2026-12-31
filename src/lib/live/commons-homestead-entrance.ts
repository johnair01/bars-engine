import { commonsScene } from './commons-account-bridge'

/** Navigation only. This signal does not confer a plot, movement receipt, or write authority. */
export const ownedHomesteadPath = '/board/homestead'

export function commonsAdventureScenePath(playtest = false): string {
  return commonsScene({ playtest })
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
