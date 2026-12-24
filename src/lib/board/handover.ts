/** The board's handover notes, read for the owner's page /board/handover (docs/HANDOVER_FOUNDRY_AND_MCP_EVENTS.md).
 *
 * The note is a repo doc, not a board record: nothing pushes it and no board store holds it, so the page reads it from the
 * deployment itself and shows the hash of the bytes it read. The module names the path, which the build cannot trace on its
 * own, so next.config.ts lists the file under `outputFileTracingIncludes` for /board/handover; a deployment without that
 * line answers null here and the page says the notes are not in it, rather than showing an empty note. */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** The one note this page reads: the session's handover, which names what landed, what was not done and the fix CI waits
 *  for. A second note is one more line here and one more entry in next.config.ts. */
export const HANDOVER = 'docs/HANDOVER_FOUNDRY_AND_MCP_EVENTS.md'

export type Handover = { path: string; text: string; title: string; digest: string; size: number }

/** The note's `# ` heading without its mark, so the page can name what it is showing; a note with no heading falls back to
 *  its first line. */
export function titleOf(text: string): string {
  const lines = text.split(/\r?\n/)
  const heading = lines.find((l) => /^#\s/.test(l)) ?? lines[0] ?? ''
  return heading.replace(/^#+\s*/, '').trim()
}

const CACHE_MS = 60_000
let cache: { note: Handover; at: number } | null = null

/** The note as this deployment carries it, with its title and the hash of its bytes, or null where the file is not in the
 * build. Read once a minute, so a page load costs one file read; development reads it every time, so an edit shows. */
export async function readHandover(): Promise<Handover | null> {
  const now = Date.now()
  if (cache && process.env.NODE_ENV !== 'development' && now - cache.at < CACHE_MS) return cache.note
  const bytes = await readFile(path.join(process.cwd(), HANDOVER)).catch(() => null)
  if (!bytes) return null
  const text = bytes.toString('utf8')
  const note: Handover = {
    path: HANDOVER,
    text,
    title: titleOf(text),
    size: bytes.length,
    digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  }
  cache = { note, at: now }
  return note
}
