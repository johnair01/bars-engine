'use client'

/** One scoped relay for sandboxed game scenes; the scene never receives the session cookie. */
export function connectAccountScene(frame: HTMLIFrameElement, namespace: 'commons' | 'homestead',
  allowed: (method: unknown, path: unknown) => path is string) {
  let active = true
  const receive = async (event: MessageEvent) => {
    if (!active || event.source !== frame.contentWindow ||
        (event.origin !== 'null' && event.origin !== window.location.origin) ||
        event.data?.kind !== namespace + '-account-request-v1') return
    const source = frame.contentWindow
    const { requestId, method, path, body } = event.data
    if (typeof requestId !== 'string' || requestId.length > 100) return
    let status = 400, reply: unknown = { error: 'Unsupported account action' }
    if (allowed(method, path)) {
      try {
        const response = await fetch(path, { method, cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
        status = response.status
        reply = await response.json()
      } catch { status = 503; reply = { error: 'The account connection is unavailable' } }
    }
    if (active && frame.contentWindow === source) {
      source?.postMessage({ kind: namespace + '-account-response-v1', requestId, status, body: reply }, '*')
      const destination = namespace === 'homestead' && path === '/api/homestead' && method === 'POST' && status === 200
        ? homesteadRepairDestination(body, reply) : null
      if (destination) window.location.assign(destination)
    }
  }
  window.addEventListener('message', receive)
  return () => { active = false; window.removeEventListener('message', receive) }
}

export function allowedHomesteadRequest(method: unknown, path: unknown): path is string {
  if (typeof path !== 'string') return false
  if (path === '/api/homestead') return method === 'GET' || method === 'POST'
  return method === 'GET' && /^\/api\/homestead\?barId=c[a-z0-9]{24}$/.test(path)
}

/** Navigate only on an exact same-origin child route returned by the authenticated server. */
export function homesteadRepairDestination(body: unknown, reply: unknown): string | null {
  if (!body || typeof body !== 'object' || !reply || typeof reply !== 'object') return null
  const b = body as Record<string, unknown>, r = reply as Record<string, unknown>
  if (!(b.action === 'enter_repair' && r.mode === 'entered' || b.action === 'resume_repair' && r.mode === 'resumed') ||
      r.ok !== true || typeof b.barId !== 'string' || !/^c[a-z0-9]{24}$/.test(b.barId) ||
      typeof r.path !== 'string' || typeof r.runId !== 'string') return null
  if (!/^\/adventures\/c[a-z0-9]{24}\/play\?/.test(r.path)) return null
  const u = new URL(r.path, 'https://homestead.invalid')
  if (u.origin !== 'https://homestead.invalid' || u.hash ||
      !/^\/adventures\/c[a-z0-9]{24}\/play$/.test(u.pathname) ||
      [...u.searchParams.keys()].sort().join(',') !== 'questId,returnTo,runId' ||
      !/^c[a-z0-9]{24}$/.test(u.searchParams.get('questId') || '') ||
      u.searchParams.get('runId') !== r.runId || !/^c[a-z0-9]{24}$/.test(r.runId) ||
      u.searchParams.get('returnTo') !== '/board/homestead?barId=' + b.barId) return null
  return u.pathname + u.search
}
