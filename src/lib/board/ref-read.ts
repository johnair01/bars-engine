import 'server-only'
import { manifest, readRefObject } from '@/lib/board/content-store'

/** A look's refs folder under the callsheet stills: `council/callsheets/stills/<look>/refs/<source>/<file>`. Nothing
 *  else, and never a path that climbs out of one. /board/refs and read_picture share this one rule. */
export const REF_PATH = /^council\/callsheets\/stills\/[A-Za-z0-9._/ -]+\/refs\/[A-Za-z0-9._/ -]+$/

export const isRefPath = (p: string): boolean => REF_PATH.test(p) && !p.includes('..')

/** The manifest path a caller named, as a bare path or a /board/refs/ link, or null when it names no reference. */
export function refPathOf(value: string): string | null {
  const v = value.trim()
  const m = v.match(/\/board\/refs\/(.+?)(?:[?#].*)?$/)
  let p = m ? m[1] : v
  try { p = m ? p.split('/').map(decodeURIComponent).join('/') : p } catch { return null }
  return isRefPath(p) ? p : null
}

/** The bytes a reference path points at, from the refs namespace and never from `sha/` (2026-11-09: a reference read
 *  from `sha/` is reachable to anyone who learns its hash). Null when the path was never pushed. */
export async function readRefPath(p: string): Promise<{ body: ReadableStream<Uint8Array>; type: string; sha: string } | null> {
  if (!isRefPath(p)) return null
  const entry = (await manifest()).files[p]
  const got = entry ? await readRefObject(entry.sha) : null
  return entry && got ? { body: got.body, type: entry.type, sha: entry.sha } : null
}
