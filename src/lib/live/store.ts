/**
 * Live game files: a game prototype's files kept in the board content store (src/lib/board/content-store.ts) and served
 * at /live/<game>/<file>, so an agent changes a prototype through the MCP tools with no pull request, no build and no
 * daily ship (Wendell, 2026-11-24: "so that our agents aren't being gummed up with lint tests for every change").
 *
 * The files have their own manifest, `live/manifest.json`, apart from the council's: a council push removes every
 * path main does not hold (six-faces-council board/push_content.py), so live files in that manifest would vanish on
 * its next push. Bytes are stored once by sha256 under `sha/`, beside the board's, and never deleted, so each path's
 * last versions stay one call away (`revertLiveFile`).
 *
 * A game's kit is its source beside it: the scripts, frames and style files a person or agent needs to extend the game
 * (Wendell, 2026-12-01: "At the very least we need to update the MCP so people can extend the battle animations work").
 * Kit files keep their own manifest, `kit/manifest.json`, share the `sha/` bytes and versions, and are never served at
 * /live: only the board's MCP tools read them, so a game's source stays with the people who hold a board key.
 */
import { NO_CARD_SHIM } from './no-card'
import { createHash } from 'node:crypto'
import { backend } from '@/lib/board/content-store'

/** `pins`: the sha256 values a live page's text holds, so a file it loads by sha is not replaced without it (pins.ts). */
export type LiveEntry = { sha: string; type: string; size: number; at: string; by?: string; ticket?: string; pins?: string[] }
export type LiveManifest = { at: string; files: Record<string, LiveEntry>; history: Record<string, LiveEntry[]> }

const HISTORY = 10
export const MAX_FILE_BYTES = 3 * 1024 * 1024

/** The file types a live game may hold, by extension. */
export const LIVE_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  tmj: 'application/json',
  tsj: 'application/json',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  glb: 'model/gltf-binary',
  bbmodel: 'application/json',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
}

const TEXT_EXT = new Set(['html', 'js', 'mjs', 'css', 'json', 'tmj', 'tsj', 'md', 'txt', 'svg', 'bbmodel'])

/** A kit also holds what builds the game: scripts and data files that are never served, so they are safe to keep. */
export const KIT_TYPES: Record<string, string> = {
  ...LIVE_TYPES,
  py: 'text/x-python; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  yaml: 'text/yaml; charset=utf-8',
  yml: 'text/yaml; charset=utf-8',
  toml: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  sh: 'text/plain; charset=utf-8',
}
const KIT_TEXT_EXT = new Set([...TEXT_EXT, 'py', 'ts', 'yaml', 'yml', 'toml', 'csv', 'sh'])

/** One set of game files with its own manifest: the live files served at /live, or the kits that are never served. */
type Shelf = { key: string; types: Record<string, string>; text: Set<string>; example: string }
const LIVE: Shelf = { key: 'live/manifest.json', types: LIVE_TYPES, text: TEXT_EXT, example: 'lantern-walk/index.html' }
const KIT: Shelf = { key: 'kit/manifest.json', types: KIT_TYPES, text: KIT_TEXT_EXT, example: 'sect-battle/dev/pix.py' }

const extOf = (path: string) => (path.split('/').pop() ?? '').split('.').pop()?.toLowerCase() ?? ''

/** `<game>/<file>`: a lower-case game slug, then folders and a file name with a known extension. */
function pathError(shelf: Shelf, path: string): string | null {
  if (typeof path !== 'string' || !path) return `path is \`<game>/<file>\`, e.g. \`${shelf.example}\``
  if (path.includes('..') || path.includes('//') || path.startsWith('/')) return `${path}: no "..", "//" or leading "/"`
  if (!/^[a-z0-9][a-z0-9-]{0,47}\/[A-Za-z0-9._\/-]{1,200}$/.test(path))
    return `${path}: a game slug (a-z, 0-9, -) then a file path of letters, digits, ".", "_", "-" and "/"`
  if (!shelf.types[extOf(path)]) return `${path}: the extension must be one of ${Object.keys(shelf.types).join(', ')}`
  return null
}

export const livePathError = (path: string) => pathError(LIVE, path)
export const kitPathError = (path: string) => pathError(KIT, path)
export const typeExt = (path: string): string | null => LIVE_TYPES[extOf(path)] ?? null
export const isText = (path: string) => TEXT_EXT.has(extOf(path))
export const isKitText = (path: string) => KIT_TEXT_EXT.has(extOf(path))
/** The sha256 values written in a page's text, each once. */
export const pagePins = (text: string): string[] => [...new Set(text.match(/\b[0-9a-f]{64}\b/g) ?? [])].slice(0, 200)
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

function store() {
  const b = backend()
  if (!b) throw new Error('no content store configured (BOARD_BLOB_READ_WRITE_TOKEN; a local dev server uses .local-dev/content-store)')
  return b
}

const caches = new Map<string, { m: LiveManifest; at: number; b: unknown }>()
const CACHE_MS = 5_000

export const liveManifest = (fresh = false) => shelfManifest(LIVE, fresh)

async function shelfManifest(shelf: Shelf, fresh = false): Promise<LiveManifest> {
  const b = store()
  const cache = caches.get(shelf.key)
  if (!fresh && cache && cache.b === b && Date.now() - cache.at < CACHE_MS) return cache.m
  const got = await b.read(shelf.key).catch(() => null)
  let m: LiveManifest = { at: '', files: {}, history: {} }
  if (got) {
    try {
      const parsed = JSON.parse(await new Response(got.body).text()) as Partial<LiveManifest>
      m = { at: parsed.at ?? '', files: parsed.files ?? {}, history: parsed.history ?? {} }
    } catch { /* keep empty */ }
  }
  caches.set(shelf.key, { m, at: Date.now(), b })
  return m
}

async function writeManifest(shelf: Shelf, m: LiveManifest) {
  const b = store()
  await b.write(shelf.key, new TextEncoder().encode(JSON.stringify(m)), 'application/json')
  caches.set(shelf.key, { m, at: Date.now(), b })
}

function point(m: LiveManifest, path: string, e: LiveEntry): LiveManifest {
  const prev = m.files[path]
  const history = { ...m.history }
  if (prev && prev.sha !== e.sha) history[path] = [prev, ...(history[path] ?? []).filter(h => h.sha !== prev.sha)].slice(0, HISTORY)
  return { at: e.at, files: { ...m.files, [path]: e }, history }
}

export type PutResult = { path: string; sha: string; size: number; previous: string | null; same: boolean; url: string }

/** Stores one file's bytes and points its path at them. Writing the same bytes again changes nothing. */
async function putFile(shelf: Shelf, path: string, bytes: Uint8Array, by?: string, ticket?: string): Promise<Omit<PutResult, 'url'>> {
  const err = pathError(shelf, path)
  if (err) throw new Error(err)
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`${path}: ${bytes.length} bytes is over the ${MAX_FILE_BYTES}-byte limit`)
  const sha = sha256(bytes), type = shelf.types[extOf(path)]
  const m = await shelfManifest(shelf, true)
  const prev = m.files[path] ?? null
  if (prev?.sha === sha) return { path, sha, size: bytes.length, previous: sha, same: true }
  await store().write('sha/' + sha, bytes, type)
  const pins = shelf === LIVE && /^(html|m?js)$/.test(extOf(path)) ? { pins: pagePins(new TextDecoder().decode(bytes)) } : {}
  await writeManifest(shelf, point(m, path, { sha, type, size: bytes.length, at: new Date().toISOString(), ...(by ? { by } : {}), ...(ticket ? { ticket } : {}), ...pins }))
  return { path, sha, size: bytes.length, previous: prev?.sha ?? null, same: false }
}

/** Points a path back at one of its earlier versions (any sha its history holds). */
async function revertFile(shelf: Shelf, path: string, sha: string, by?: string): Promise<Omit<PutResult, 'url'>> {
  const err = pathError(shelf, path)
  if (err) throw new Error(err)
  const m = await shelfManifest(shelf, true)
  const prev = m.files[path] ?? null
  const old = (m.history[path] ?? []).find(h => h.sha === sha)
  if (!old) throw new Error(`${path}: no earlier version ${sha.slice(0, 12)}; the list's history shows them`)
  await writeManifest(shelf, point(m, path, { ...old, at: new Date().toISOString(), ...(by ? { by } : {}) }))
  return { path, sha, size: old.size, previous: prev?.sha ?? null, same: false }
}

/** Takes a path off a manifest. Its bytes and history stay, so revert brings it back. */
async function removeFile(shelf: Shelf, path: string): Promise<{ path: string; removed: boolean }> {
  const m = await shelfManifest(shelf, true)
  const prev = m.files[path]
  if (!prev) return { path, removed: false }
  const files = { ...m.files }
  delete files[path]
  const history = { ...m.history, [path]: [prev, ...(m.history[path] ?? []).filter(h => h.sha !== prev.sha)].slice(0, HISTORY) }
  await writeManifest(shelf, { at: new Date().toISOString(), files, history })
  return { path, removed: true }
}

async function readFile(shelf: Shelf, path: string): Promise<{ body: ReadableStream<Uint8Array>; entry: LiveEntry } | null> {
  if (pathError(shelf, path)) return null
  const entry = (await shelfManifest(shelf)).files[path]
  if (!entry) return null
  const got = await store().read('sha/' + entry.sha).catch(() => null)
  return got ? { body: got.body, entry } : null
}

/** One exact revision of a path: the current one or any its history holds. Null when the path never held that sha. */
async function readRevision(shelf: Shelf, path: string, sha: string): Promise<{ body: ReadableStream<Uint8Array>; entry: LiveEntry } | null> {
  if (pathError(shelf, path) || !/^[0-9a-f]{64}$/.test(sha)) return null
  const m = await shelfManifest(shelf)
  let entry = m.files[path]?.sha === sha ? m.files[path] : (m.history[path] ?? []).find(h => h.sha === sha)
  if (!entry) entry = (await shelfManifest(shelf, true)).history[path]?.find(h => h.sha === sha)
  if (!entry) return null
  const got = await store().read('sha/' + sha).catch(() => null)
  return got ? { body: got.body, entry } : null
}

async function listFiles(shelf: Shelf, game?: string): Promise<{ games: string[]; files: Record<string, LiveEntry>; history: LiveManifest['history'] }> {
  const m = await shelfManifest(shelf, true)
  const pick = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([p]) => !game || p.startsWith(game + '/')))
  const games = [...new Set(Object.keys(m.files).map(p => p.split('/')[0]))].sort()
  const bare = ({ pins: _pins, ...e }: LiveEntry): LiveEntry => e
  const each = <A, B>(o: Record<string, A>, f: (a: A) => B) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
  return { games, files: each(pick(m.files), bare), history: each(pick(m.history), h => h.map(bare)) }
}

export const putLiveFile = async (path: string, bytes: Uint8Array, by?: string, ticket?: string): Promise<PutResult> =>
  ({ ...(await putFile(LIVE, path, bytes, by, ticket)), url: liveUrl(path) })
export const revertLiveFile = async (path: string, sha: string, by?: string): Promise<PutResult> =>
  ({ ...(await revertFile(LIVE, path, sha, by)), url: liveUrl(path) })
export const removeLiveFile = (path: string) => removeFile(LIVE, path)
export const readLiveFile = (path: string) => readFile(LIVE, path)
/** A past or current revision of a live path, by sha (the path's history holds the last ten). */
export const readLiveRevision = (path: string, sha: string) => readRevision(LIVE, path, sha)
/**
 * A live blob by sha alone, typed by the path's extension. Only for a sha the asset registry pins to that live path
 * (src/lib/live/asset-foundry.ts checks that), so a revision that has left the ten-deep history stays servable.
 */
export async function readLiveBlob(path: string, sha: string): Promise<{ body: ReadableStream<Uint8Array>; entry: LiveEntry } | null> {
  if (livePathError(path) || !/^[0-9a-f]{64}$/.test(sha)) return null
  const type = typeExt(path)
  if (!type) return null
  const got = await store().read('sha/' + sha).catch(() => null)
  return got ? { body: got.body, entry: { sha, type, size: 0, at: '' } } : null
}
export const listLiveFiles = (game?: string) => listFiles(LIVE, game)

export type KitPutResult = Omit<PutResult, 'url'>
export const putKitFile = (path: string, bytes: Uint8Array, by?: string): Promise<KitPutResult> => putFile(KIT, path, bytes, by)
export const revertKitFile = (path: string, sha: string, by?: string): Promise<KitPutResult> => revertFile(KIT, path, sha, by)
export const removeKitFile = (path: string) => removeFile(KIT, path)
export const readKitFile = (path: string) => readFile(KIT, path)
export const listKitFiles = (game?: string) => listFiles(KIT, game)

export const liveUrl = (path: string) => `${process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || 'https://bars-engine.vercel.app'}/live/${path}`

/** No allow-same-origin: the document gets an opaque origin, cut off from bars-engine's cookies and storage. */
export const LIVE_CSP = 'sandbox allow-scripts allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads'

export function liveHeaders(type: string, sha: string): Record<string, string> {
  return {
    'Content-Type': type,
    'Content-Security-Policy': LIVE_CSP,
    // A sandboxed page's origin is "null", so its own module scripts, JSON and models load as cross-origin requests.
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ETag: `"${sha}"`,
  }
}

/** A sandboxed page's localStorage and sessionStorage throw on first touch, and 25 prototypes in public/ use them. This
 * shim, put first in each live HTML page, gives them memory-backed stores, so the game runs and forgets on reload. */
export const STORAGE_SHIM = '<script>(function(){function M(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},'
  + 'setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},'
  + 'get length(){return Object.keys(d).length}}}["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){'
  + 'try{Object.defineProperty(window,n,{value:M(),configurable:true})}catch(_){}}})})()</script>'

/** The page with the storage and no-graphics-card scripts before its first script: after <head> when it has one, else at the
 * very start. A <header> is not a <head>: a page with only a header used to get them after its import map, too late. */
export function withShim(html: string): string {
  const head = /<head(?:\s[^>]*)?>/i.exec(html), at = head ? head.index + head[0].length : 0
  return html.slice(0, at) + STORAGE_SHIM + NO_CARD_SHIM + html.slice(at)
}
