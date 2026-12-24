/**
 * The seal over the game ontology and the mechanics atlas (six-faces-council council-knowledge-gateway-001, sealed pass
 * records/council-knowledge-gateway-001_2026-12-06).
 *
 * The content store keeps every pushed file once under its hash and a manifest that moves. The council's
 * board/push_content.py also pushes `ontology/revision.json`, the bill of lading over the files a lane inherits:
 * {repo, commit, files: {path: sha256}}. The seal is computed here, never stored: it is lit when every path the
 * revision lists is in the manifest at the listed sha, and dark, with the paths named, when one is missing or differs.
 * The commit is what the pusher said (push_content.py refuses to stamp when the sealed paths differ from origin/main),
 * so every answer calls it self-attested until a council session with repo access compares the store with git.
 */
import { createHash } from 'node:crypto'
import { manifest, readObject, readText } from './content-store'

export const REVISION = 'ontology/revision.json'
export const ATLAS = 'ontology/v0.1/source/atlas-mechanics.yaml'
/** A text part is cut on a line boundary at or under this many bytes (about 4,000 tokens). */
export const PART_BYTES = 16_384
/** An atlas lookup answers at most this many ids a call. */
export const ATLAS_IDS_MAX = 10

export type Revision = { repo: string; commit: string; files: Record<string, string> }
export type Seal = {
  state: 'lit' | 'dark'
  reason: string
  drifted: { path: string; revision_sha: string; store_sha: string }[]
  missing: string[]
}

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

/** What the council pushed as ontology/revision.json, with the hash of that file; null when absent or malformed. */
export async function readRevision(): Promise<{ revision: Revision; sha: string | null } | null> {
  const text = await readText(REVISION)
  if (!text) return null
  try {
    const r = JSON.parse(text) as Partial<Revision>
    if (typeof r.commit !== 'string' || !r.files || typeof r.files !== 'object') return null
    return { revision: { repo: String(r.repo ?? ''), commit: r.commit, files: r.files as Record<string, string> }, sha: sha256(text) }
  } catch { return null }
}

export const pushedFrom = (r: Revision | null) =>
  r ? `pushed from commit ${r.commit.slice(0, 12)} (self-attested)` : null

/** The seal over the revision's files. Pure over the two inputs. */
export function sealOf(rev: Revision | null, files: Record<string, { sha: string }>): Seal {
  if (!rev) {
    return { state: 'dark', reason: `${REVISION} is not in the store: the council has not pushed a revision`, drifted: [], missing: [] }
  }
  const drifted: Seal['drifted'] = [], missing: string[] = []
  for (const [path, want] of Object.entries(rev.files)) {
    const have = files[path]?.sha
    if (!have) missing.push(path)
    else if (have !== want) drifted.push({ path, revision_sha: want, store_sha: have })
  }
  if (!drifted.length && !missing.length) {
    return { state: 'lit', reason: `every file ${REVISION} lists is in the store at its listed sha`, drifted, missing }
  }
  const parts = [missing.length ? `${missing.length} not in the store` : '', drifted.length ? `${drifted.length} differ from the revision` : '']
  return { state: 'dark', reason: parts.filter(Boolean).join(', '), drifted, missing }
}

/** Text cut on line boundaries into parts of at most `cap` bytes; a line longer than the cap is cut by character. */
export function splitParts(text: string, cap = PART_BYTES): string[] {
  const parts: string[] = []
  let cur = '', curBytes = 0
  const flush = () => { if (cur) parts.push(cur); cur = ''; curBytes = 0 }
  for (const line of text.split(/(?<=\n)/)) {
    const bytes = Buffer.byteLength(line)
    if (bytes > cap) {
      flush()
      let piece = '', pieceBytes = 0
      for (const ch of line) {
        const b = Buffer.byteLength(ch)
        if (pieceBytes + b > cap) { parts.push(piece); piece = ''; pieceBytes = 0 }
        piece += ch; pieceBytes += b
      }
      cur = piece; curBytes = pieceBytes
      continue
    }
    if (curBytes + bytes > cap) flush()
    cur += line; curBytes += bytes
  }
  flush()
  return parts.length ? parts : ['']
}

export type PartRead = { path: string; sha: string; size: number; part: number; parts: number; text: string; pinned: boolean; note: string | null }

/** One bounded part of one stored file. `sha` pins an older object the store still holds; otherwise the file the
 * manifest points at now, whose bytes must hash to the manifest's sha. */
export async function readPart(path: string, part: number, pin?: string): Promise<{ read: PartRead | null; error: string | null }> {
  let text: string, sha: string
  if (pin) {
    const got = await readObject(pin)
    if (!got) return { read: null, error: `the store holds no object with sha ${pin}` }
    text = await new Response(got.body).text()
    sha = sha256(text)
    if (sha !== pin) return { read: null, error: `the object stored under ${pin} hashes to ${sha}` }
    const now = (await manifest()).files[path]?.sha
    if (!/^(text\/|application\/json)/.test(got.type ?? '')) return { read: null, error: `sha ${pin} is not a text object` }
    const note = now && now !== pin ? `pinned to an older sha; the store points ${path} at ${now} now` : null
    return finish(path, sha, text, part, true, note)
  }
  const entry = (await manifest()).files[path]
  const body = entry ? await readText(path) : null
  if (!entry || body === null) return { read: null, error: `${path} is not in the store` }
  sha = sha256(body)
  if (sha !== entry.sha) return { read: null, error: `${path}: the stored bytes hash to ${sha}, not the manifest's ${entry.sha}` }
  return finish(path, sha, body, part, false, null)
}

function finish(path: string, sha: string, text: string, part: number, pinned: boolean, note: string | null) {
  const parts = splitParts(text)
  if (!Number.isInteger(part) || part < 1 || part > parts.length) {
    return { read: null, error: `${path} has ${parts.length} part${parts.length === 1 ? '' : 's'}; part ${part} is not one of them` }
  }
  return { read: { path, sha, size: Buffer.byteLength(text), part, parts: parts.length, text: parts[part - 1], pinned, note }, error: null }
}

// ------------------------------------------------------------------ atlas

export type AtlasEntry = { id: string; name: string; line: number; fields: Record<string, string> }

/** The atlas's entries (`- id:` blocks of two-space-indented scalar fields), in file order. */
export function atlasEntries(text: string): AtlasEntry[] {
  const out: AtlasEntry[] = []
  let cur: AtlasEntry | null = null
  for (const [i, l] of text.split(/\r?\n/).entries()) {
    const head = /^- id:\s*(\S+)\s*$/.exec(l)
    if (head) { cur = { id: head[1], name: '', line: i + 1, fields: {} }; out.push(cur); continue }
    if (!cur) continue
    if (/^\S/.test(l)) { cur = null; continue }
    const f = /^ {2}([A-Za-z_]+):\s*(.*?)\s*$/.exec(l)
    if (f) { cur.fields[f[1]] = f[2]; if (f[1] === 'name') cur.name = f[2] }
  }
  return out
}

/** The entry an id (`allocation-area-majority`, or `atlas:allocation-area-majority`) or its exact name asks for. */
export function findAtlas(entries: AtlasEntry[], asked: string): AtlasEntry | null {
  const want = asked.trim().replace(/^atlas:/i, '').toLowerCase()
  return entries.find(e => e.id.toLowerCase() === want) ?? entries.find(e => e.name.toLowerCase() === want) ?? null
}
