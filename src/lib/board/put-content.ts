/**
 * put_content: what six-faces-council board/push_content.py does for named files, through the MCP door, so a session
 * whose proxy refuses bars-engine.vercel.app can still land a callsheet or a loop (brief records/board-push-and-chat-tickets,
 * Wendell 2026-11-28: "Everything should work through the API"). It writes the same content store, under the same
 * allow list (content-store.ts ALLOWED), and never removes a path; removal stays with push_content.py.
 */
import { createHash } from 'node:crypto'
import { allowedPath, manifest, setEntries, storeObject, TYPES, type Entry } from './content-store'

export const MAX_CONTENT_FILES = 50
/** The two board pages need the contrast and served-view checks of a full clone, so they stay with the script. */
const PAGES = new Set(['board/council-board.html', 'board/nonprofit/nonprofit-board.html'])
/** The laws reach the store from main through board/push_content.py, never through this door (AGENTS.md: "Main keeps
 * laws (faces.yaml, canon, spec kits) and code, which go by pull request"; council-knowledge-gateway-001): a write
 * session signs with a self-declared `by`, so a law it could write would be a forgery. */
const LAWS = ['council/faces.yaml', 'council/pipeline.yaml']
const LAW_FOLDERS = ['ontology/', 'canon/']
export const isLaw = (p: string) => LAWS.includes(p) || LAW_FOLDERS.some(f => p.startsWith(f))
const BY_EXT: Record<string, string> = {
  html: 'text/html; charset=utf-8', json: 'application/json', md: 'text/markdown; charset=utf-8',
  yaml: 'text/yaml; charset=utf-8', yml: 'text/yaml; charset=utf-8',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
}

export type ContentFile = { path?: unknown; text?: unknown; base64?: unknown }
export type ContentResult =
  | { path: string; status: 'written'; sha: string; size: number; replaced: string | null }
  | { path: string; status: 'same'; sha: string; size: number }
  | { path: string; status: 'refused'; reason: string }

export function contentType(path: string): string | null {
  const t = BY_EXT[path.split('.').pop()?.toLowerCase() ?? '']
  return t && TYPES.has(t) ? t : null
}

type Plan = { path: string; bytes: Buffer; type: string; sha: string }

export async function putContent(files: ContentFile[], dry = false): Promise<{ results: ContentResult[]; mismatched: string[] }> {
  const results: ContentResult[] = []
  const plans: Plan[] = []
  const seen = new Set<string>()
  for (const f of files) {
    const path = typeof f.path === 'string' ? f.path : ''
    const refuse = (reason: string) => results.push({ path: path || '(no path)', status: 'refused', reason })
    if (!path) { refuse('a file needs path'); continue }
    if (seen.has(path)) { refuse('the same path twice in one call'); continue }
    seen.add(path)
    if (PAGES.has(path)) { refuse('a board page is pushed by board/push_content.py, which runs its contrast and served-view checks'); continue }
    if (isLaw(path)) { refuse('a law (faces.yaml, pipeline.yaml, ontology/, canon/) reaches the store from main through board/push_content.py, not through put_content'); continue }
    if (!allowedPath(path)) { refuse('not on the content allow list (the same list push_content.py uses)'); continue }
    const type = contentType(path)
    if (!type) { refuse('no content type for this extension'); continue }
    const hasText = typeof f.text === 'string', hasB64 = typeof f.base64 === 'string'
    if (hasText === hasB64) { refuse('give exactly one of text or base64'); continue }
    const bytes = hasText ? Buffer.from(f.text as string, 'utf8') : Buffer.from(f.base64 as string, 'base64')
    if (bytes.length === 0) { refuse('the file is empty'); continue }
    if (type === 'application/json') {
      try { JSON.parse(bytes.toString('utf8')) } catch { refuse('the file is not valid JSON'); continue }
    }
    plans.push({ path, bytes, type, sha: createHash('sha256').update(bytes).digest('hex') })
  }

  const before = (await manifest(true)).files
  const set: Record<string, Entry> = {}
  const done = new Map<string, ContentResult>()
  for (const p of plans) {
    const old = before[p.path]
    if (old?.sha === p.sha) { done.set(p.path, { path: p.path, status: 'same', sha: p.sha, size: p.bytes.length }); continue }
    done.set(p.path, { path: p.path, status: 'written', sha: p.sha, size: p.bytes.length, replaced: old?.sha ?? null })
    set[p.path] = { sha: p.sha, type: p.type, size: p.bytes.length }
  }
  let mismatched: string[] = []
  if (!dry && Object.keys(set).length) {
    for (const p of plans) if (set[p.path]) await storeObject(p.sha, p.bytes, p.type)
    await setEntries(set)
    const after = (await manifest(true)).files
    mismatched = Object.keys(set).filter(p => after[p]?.sha !== set[p].sha)
  }
  return { results: [...results, ...done.values()], mismatched }
}
