/** The sandboxed Commons scene may ask its signed-in host for only these actions. */
export function allowedCommonsRequest(method: unknown, path: unknown): path is string {
  if (typeof method !== 'string' || typeof path !== 'string') return false
  if (path === '/api/creations') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/quest-seed') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/quest-seed/play') return method === 'POST'
  if (/^\/api\/creations\/quest-seed\/play\?seedId=commons-seed-[a-f0-9]{32}$/.test(path)) return method === 'GET'
  return method === 'PATCH' && /^\/api\/creations\/creation-[a-f0-9]{32}$/.test(path)
}
