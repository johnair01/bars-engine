/**
 * The character the scene dresses the player in, as the scene's own address reads it (char, mesh, name, phys, shoe, skin).
 * A character the player carries in on the host's address wins over the saved one, because the save can land after the
 * walk-out tap. Only /live/ bodies and the creator's tone ids pass; the scene checks each again.
 */
export type CarriedQuery = Record<string, string | string[] | undefined>
export type SavedCharacter = { body: { door: string }; skin?: string; identity?: { name?: string } } | null
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const CHECKS: Record<string, RegExp> = {
  char: /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/,
  mesh: /^\/live\/[A-Za-z0-9_\-/.]+\.glb$/,
  phys: /^[a-z]+\.-?\d{1,3}(~[a-z]+\.-?\d{1,3})*$/,
  shoe: /^[a-z0-9_-]+__[a-z-]+$/,
  skin: /^(made|[1-9]|10)$/,
  name: /^[^<>&"]{1,40}$/,
}
export function sceneCharacter(query: CarriedQuery, saved: SavedCharacter): URLSearchParams {
  const out = new URLSearchParams()
  const take = (k: string, v: string) => { if (v && CHECKS[k].test(v) && !(k === 'mesh' && v.includes('..'))) out.set(k, v) }
  if (one(query.char)) { for (const k of Object.keys(CHECKS)) take(k, one(query[k])); if (out.has('char')) return out }
  if (!saved) return out
  take('char', saved.body.door)
  if (!out.has('char')) return out
  take('name', saved.identity?.name ?? '')
  if (saved.skin && saved.skin !== 'made') take('skin', saved.skin)
  return out
}

/** The Commons scene the signed-in host opens. `?workbench=1` opens the one whose exhibits work as benches. */
export function commonsScene({ playtest = false, workbench = false, character }: { playtest?: boolean; workbench?: boolean; character?: URLSearchParams } = {}) {
  const page = workbench ? 'workbench-commons.html' : 'first-adventure-owned-bars-boot-portal.html'
  const dressed = !playtest && !workbench && character?.has('char') ? '&' + character.toString() : ''
  return `/live/commons-shared-foundation-001/candidate/${page}?native=1${playtest ? '&playtest=1' : ''}${dressed}`
}

/** The sandboxed Commons scene may ask its signed-in host for only these actions. */
export function allowedCommonsRequest(method: unknown, path: unknown, body?: unknown): path is string {
  if (typeof method !== 'string' || typeof path !== 'string') return false
  if (method === 'GET' && path.startsWith('/api/feedback/commons?target='))
    return commonsTarget(path.slice('/api/feedback/commons?target='.length))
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
  return (method === 'GET' || method === 'PATCH') && /^\/api\/creations\/creation-[a-f0-9]{32}$/.test(path)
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
