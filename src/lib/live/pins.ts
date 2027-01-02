/**
 * The pin guard: a live page can load a file by its exact sha256 and refuse any other bytes. The creator room does, so a
 * new body published alone would leave the room empty. Nothing said so until someone opened it (record
 * weed-chats-act-on-an-old-picture-20270102-001).
 *
 * put_live_files asks this before it writes. When a file it replaces has its current sha written in a live .html or .js
 * page, and the call does not bring that page along, the put is refused whole and the answer names the page and both shas.
 *
 * A page's shas are kept on its manifest entry when it is published (`pins`, store.ts). Pages published before that have
 * none, so the ones in the same game or under the same ticket as the replaced file are read instead, and no others.
 */
import { isCandidatePath } from '@/lib/work/inheritance-gate'
import { liveManifest, readLiveFile, pagePins, sha256, type LiveEntry } from './store'

const READ_AT_MOST = 40
const isPage = (path: string) => /\.(html|js|mjs)$/i.test(path)

const bytesOf = (f: Record<string, unknown>): Uint8Array | null =>
  typeof f.text === 'string' ? new TextEncoder().encode(f.text)
    : typeof f.base64 === 'string' ? new Uint8Array(Buffer.from(f.base64, 'base64')) : null

/**
 * Why this put would break a page that is not in it, or null. `own`: read pages of the same game only, for a world
 * steward, whose call may not be stopped by, or told about, a page outside their world.
 */
export async function pinned(files: Record<string, unknown>[], own = false): Promise<string | null> {
  const m = await liveManifest(true)
  const sent = new Map(files.map((f) => [typeof f.path === 'string' ? f.path.trim() : '', bytesOf(f)]))
  const changes: { path: string; was: LiveEntry; now: string }[] = []
  for (const [path, bytes] of sent) {
    const was = m.files[path]
    if (!bytes || !was || isPage(path)) continue
    const now = sha256(bytes)
    if (now !== was.sha) changes.push({ path, was, now })
  }
  if (!changes.length) return null
  const gameOf = (path: string) => path.split('/')[0]
  const near = (path: string, e: LiveEntry) =>
    changes.some((c) => gameOf(path) === gameOf(c.path) || (!!e.ticket && e.ticket === c.was.ticket))
  let reads = 0
  const broken: string[] = []
  for (const [path, entry] of Object.entries(m.files)) {
    if (!isPage(path) || isCandidatePath(path) || (own && !changes.some((c) => gameOf(c.path) === gameOf(path)))) continue
    let holds = entry.pins
    if (!holds && near(path, entry) && reads < READ_AT_MOST) {
      reads++
      const got = await readLiveFile(path).catch(() => null)
      holds = got ? pagePins(await new Response(got.body).text()) : []
    }
    if (!holds?.length) continue
    const coming = sent.get(path)
    const after = coming ? pagePins(new TextDecoder().decode(coming)) : holds
    for (const c of changes) if (holds.includes(c.was.sha) && after.includes(c.was.sha))
      broken.push(`${path} loads ${c.path} only as sha ${c.was.sha}; write ${c.now} there`)
  }
  return broken.length ? `put_live_files refused, nothing was published: ${broken.slice(0, 5).join('. ')}. Change the page and send it in this same call, `
    + 'so neither is live without the other.' : null
}
