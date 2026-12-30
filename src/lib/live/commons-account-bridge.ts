/** The sandboxed Commons scene may ask its signed-in host for only these actions. */
export function allowedCommonsRequest(method: unknown, path: unknown, body?: unknown): path is string {
  if (typeof method !== 'string' || typeof path !== 'string') return false
  if (path === '/api/creations') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/owned-bars') return method === 'GET'
  if (path === '/api/creations/insight-grants') {
    if (method === 'GET') return true
    if (method !== 'POST' || !body || typeof body !== 'object' || Array.isArray(body)) return false
    const b = body as Record<string, unknown>
    return b.scope === 'satchel-read' && b.action === 'accept' &&
      typeof b.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(b.id) &&
      typeof b.includePrivatePhotos === 'boolean' &&
      Object.keys(b).every(k => ['scope', 'action', 'id', 'includePrivatePhotos'].includes(k))
  }
  if (/^\/api\/assets\/private-photo\?id=photo-[a-f0-9]{64}$/.test(path)) return method === 'GET'
  if (path === '/api/creations/quest-seed') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/quest-seed/play') return method === 'POST'
  if (/^\/api\/creations\/quest-seed\/play\?seedId=commons-seed-[a-f0-9]{32}$/.test(path)) return method === 'GET'
  return method === 'PATCH' && /^\/api\/creations\/creation-[a-f0-9]{32}$/.test(path)
}
