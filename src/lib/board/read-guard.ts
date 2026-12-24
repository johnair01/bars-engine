/**
 * @file Read guard for board_saves: byte budgets, truncation and size logging.
 * @description Prisma Accelerate refuses any answer past 5 MB (P6009). Reads that can grow with the store go through
 * these helpers so they cut at a byte budget and say they were cut, rather than fail. The same helpers measure each
 * read, so a read nearing the cap shows in the log before it fails.
 */

export const ACCELERATE_CAP_BYTES = 5_000_000
/** One read answers at most this much; well under the cap so a second field or a wrapper cannot tip it over. */
export const READ_BUDGET_BYTES = 2_000_000
/** A read past this share of the cap is reported (log line now; a board row once the posting step lands). */
export const NEAR_CAP_SHARE = 0.5

const bytesOf = (v: unknown) => Buffer.byteLength(JSON.stringify(v) ?? '', 'utf8')

/** Keep rows, in order, until the next one would pass the budget. The first row always stays, so one large row still
 * answers. `truncated` says rows were left out. */
export function capByBytes<T>(rows: T[], budget = READ_BUDGET_BYTES, size: (r: T) => number = bytesOf): { rows: T[]; bytes: number; truncated: boolean } {
  const out: T[] = []
  let bytes = 0
  for (const r of rows) {
    const b = size(r)
    if (out.length && bytes + b > budget) return { rows: out, bytes, truncated: true }
    out.push(r); bytes += b
  }
  return { rows: out, bytes, truncated: false }
}

/** Clamp a row count for a list read: at least 1, at most `max`. */
export const capRows = (n: number | undefined, dflt = 20, max = 100) => Math.max(1, Math.min(Number.isFinite(n) ? Math.trunc(n as number) : dflt, max))

/** Keyset cursor on (received_at, id): opaque to callers, stable across inserts. */
export type Cursor = { at: string; id: string }
export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')
export function decodeCursor(s: string | undefined | null): Cursor | null {
  if (!s) return null
  try {
    const c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'))
    return typeof c?.at === 'string' && typeof c?.id === 'string' && !Number.isNaN(Date.parse(c.at)) ? { at: c.at, id: c.id } : null
  } catch { return null }
}

/** Log one board read's response bytes; true when the read passed NEAR_CAP_SHARE of the cap. */
export function noteReadBytes(name: string, bytes: number, log: (m: string) => void = console.warn): boolean {
  const near = bytes > ACCELERATE_CAP_BYTES * NEAR_CAP_SHARE
  if (near) log(`[board-read] ${name}: ${bytes} bytes is ${Math.round((bytes / ACCELERATE_CAP_BYTES) * 100)}% of the 5 MB cap`)
  return near
}
