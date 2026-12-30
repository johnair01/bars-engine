/** The Commons scene the signed-in host opens. `?workbench=1` opens the one whose exhibits work as benches. */
export function commonsScene({ playtest = false, workbench = false }: { playtest?: boolean; workbench?: boolean } = {}) {
  const page = workbench ? 'workbench-commons.html' : 'first-adventure.html'
  return `/live/commons-shared-foundation-001/candidate/${page}?native=1${playtest ? '&playtest=1' : ''}`
}

/** The sandboxed Commons scene may ask its signed-in host for only these actions. */
export function allowedCommonsRequest(method: unknown, path: unknown): path is string {
  if (typeof method !== 'string' || typeof path !== 'string') return false
  if (method === 'GET' && path.startsWith('/api/feedback/commons?target='))
    return commonsTarget(path.slice('/api/feedback/commons?target='.length))
  if (path === '/api/creations') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/quest-seed') return method === 'GET' || method === 'POST'
  if (path === '/api/creations/quest-seed/play') return method === 'POST'
  if (/^\/api\/creations\/quest-seed\/play\?seedId=commons-seed-[a-f0-9]{32}$/.test(path)) return method === 'GET'
  return method === 'PATCH' && /^\/api\/creations\/creation-[a-f0-9]{32}$/.test(path)
}

export function commonsTarget(id: unknown): id is string {
  return typeof id === 'string' && ['mcp-desk', 'joiner-axe', 'worldsmith-desk', 'sigil-foundry-desk'].includes(id)
}

// Accept only the editable observation. Never forward an arbitrary feedback body, author or lane.
export function commonsReport(input: unknown, origin: string) {
  if (!input || typeof input !== 'object') return null
  const { target, note, at } = input as Record<string, unknown>
  if (!commonsTarget(target) || typeof note !== 'string' || !note.trim() || note.length > 3600 ||
    typeof at !== 'string' || at.length > 32 || !Number.isFinite(Date.parse(at))) return null
  return { surface: 'commons-' + target, pageUrl: origin + '/board/creations/commons',
    pageTitle: 'Commons · ' + target, note: note.trim(), at }
}
