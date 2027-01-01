import 'server-only'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { capByBytes, capRows, decodeCursor, encodeCursor, noteReadBytes } from '@/lib/board/read-guard'
import { BODY_HEAD_CHARS, matchDocs, words, type DocHead, type DocMatch } from '@/lib/board/find-docs'

export type Docs = Record<string, Record<string, Record<string, unknown>>>

/** Prisma Accelerate refuses a query whose answer passes 5 MB (P6009). The council board's latest documents passed that
 * on 2026-10-31 (5.03 MB), and the one query that read them all failed: the board page lost its store and showed "This
 * view cannot save", and board-pull, session-writes and import failed with it. So the read is two steps: first the id
 * and size of each latest document (small), then the documents themselves in batches kept well under the limit. */
const BATCH_BYTES = 2_000_000
const BATCH_ROWS = 500
const BATCH_PARALLEL = 4

/** Split latest-document ids into batches of at most BATCH_BYTES (by JSON text size) and BATCH_ROWS each. A single
 * document larger than BATCH_BYTES goes alone. Exported for the test. */
export function batchIds(heads: { id: string; bytes: number }[], maxBytes = BATCH_BYTES, maxRows = BATCH_ROWS): string[][] {
  const out: string[][] = []
  let cur: string[] = [], size = 0
  for (const h of heads) {
    const b = Number(h.bytes) || 0
    if (cur.length && (size + b > maxBytes || cur.length >= maxRows)) { out.push(cur); cur = []; size = 0 }
    cur.push(h.id); size += b
  }
  if (cur.length) out.push(cur)
  return out
}

/** Heads to read: a posted row that board-pull has recorded is on main and the board page skips it, so the page's
 * read can leave it out (council pass board-store-size-1, 2026-10-31). Exported for the test. */
export function readableHeads<T extends { collection: string; recorded: boolean }>(heads: T[], leaveOutRecordedRows: boolean): T[] {
  // `records` are the council's record-only files, kept in the store and served one at a time at
  // GET /api/board/records/<id>; the page never reads them from this list, and they were 1.5 MB of the 3.98 MB read
  // on 2026-11-09 (council pass board-store-size-1).
  // `resolved` (his settled answers, one document each) reaches the page through /board/data.js, never through this
  // read: the page's store shim has no resolved collection. They were 1.15 MB of the 2.00 MB read on 2026-11-11.
  return leaveOutRecordedRows
    ? heads.filter((h) => h.collection !== 'records' && h.collection !== 'resolved' && !(h.collection === 'rows' && h.recorded))
    : heads
}

/** The latest document per (collection, docId): what the claude.ai store used to hold. With leaveOutRecordedRows, the
 * `rows` documents main already records are left out (the page's read, GET /api/board/saves); board-pull and the
 * other routes read everything. With recordKinds, the `records` collection (the council's files, 5,799 of them and
 * 50 MB on 2026-12-07) keeps only the documents of those kinds: /board/data.js needs the `resolved` ones (1.7 MB) and
 * had been reading every research file with them, which made the board page take about 14 s. */
export async function latestDocs(board: string,
  opts: { leaveOutRecordedRows?: boolean; recordKinds?: string[] } = {}): Promise<Docs> {
  // The newest id per document is picked from the index alone; only the heads that remain get a size, and the
  // collections the caller does not want are gone before any document is read. (The old query put octet_length in the
  // inner select; Postgres defers that past the sort, so it was not the slow part, but this keeps it from ever being.)
  const slim = !!opts.leaveOutRecordedRows
  const skip = slim ? Prisma.sql`AND collection NOT IN ('records', 'resolved')` : Prisma.empty
  const outer: Prisma.Sql[] = []
  if (slim) outer.push(Prisma.sql`NOT (h.collection = 'rows' AND h.recorded)`)
  if (opts.recordKinds) outer.push(opts.recordKinds.length
    ? Prisma.sql`(h.collection <> 'records' OR s.data->>'kind' IN (${Prisma.join(opts.recordKinds)}))`
    : Prisma.sql`h.collection <> 'records'`)
  const all = await db.$queryRaw<{ id: string; bytes: number; collection: string; recorded: boolean }[]>`
    SELECT h.id, h.collection, h.recorded, octet_length(s.data::text)::int AS bytes FROM (
      SELECT DISTINCT ON (collection, doc_id) id, collection, recorded_at IS NOT NULL AS recorded
      FROM board_saves WHERE board = ${board} ${skip}
      ORDER BY collection, doc_id, received_at DESC, id DESC
    ) h JOIN board_saves s ON s.id = h.id
    ${outer.length ? Prisma.sql`WHERE ${Prisma.join(outer, ' AND ')}` : Prisma.empty}`
  const heads = readableHeads<(typeof all)[number]>(all, !!opts.leaveOutRecordedRows)
  const out: Docs = {}
  // Four batches at a time: each is still under BATCH_BYTES (far below the 5 MB cap), but they no longer wait in a line,
  // and a round trip to the database is most of what a batch costs.
  const batches = batchIds(heads)
  for (let i = 0; i < batches.length; i += BATCH_PARALLEL) {
    const got = await Promise.all(batches.slice(i, i + BATCH_PARALLEL).map(ids =>
      db.boardSave.findMany({ where: { id: { in: ids } }, select: { collection: true, docId: true, data: true } })))
    for (const rows of got) for (const r of rows) (out[r.collection] ??= {})[r.docId] = r.data as Record<string, unknown>
  }
  return out
}

export async function latestDoc(board: string, collection: string, docId: string) {
  const row = await db.boardSave.findFirst({
    where: { board, collection, docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true },
  })
  return (row?.data as Record<string, unknown> | undefined) ?? null
}

/** Who wrote a document's latest save: `board` for his own page, `mcp:<principal>` for a board-server write. */
export async function latestSource(board: string, collection: string, docId: string) {
  const row = await db.boardSave.findFirst({
    where: { board, collection, docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { source: true },
  })
  return row?.source ?? null
}

/** When a document's latest save arrived, as an ISO time (null when the document holds nothing). */
export async function latestSavedAt(board: string, collection: string, docId: string) {
  const row = await db.boardSave.findFirst({
    where: { board, collection, docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { receivedAt: true },
  })
  return row?.receivedAt ? row.receivedAt.toISOString() : null
}

/**
 * Find the latest documents of one collection by words in their id, title, path or body start. Reads only the small
 * fields (never a whole document), so a collection of long records stays far under the 5 MB answer limit.
 */
export async function findDocs(board: string, collection: string,
  opts: { query?: string; kind?: string; status?: string; limit?: number } = {}): Promise<DocMatch[]> {
  return (await findDocsPage(board, collection, opts)).hits
}

/** findDocs with a keyset cursor (received_at, id) and a response byte budget: a result too big is cut and says
 * `truncated` (with `next` to continue) instead of failing with P6009. It reads `board_doc_heads`, the small
 * latest-version row of each document, so a search never loads whole JSON documents; if that table is missing or
 * errors (migration not applied, a bad trigger), it falls back to reading board_saves directly, so search degrades
 * rather than fails. */
export async function findDocsPage(board: string, collection: string,
  opts: { query?: string; kind?: string; status?: string; limit?: number; cursor?: string } = {}):
  Promise<{ hits: DocMatch[]; truncated: boolean; next: string | null; servedFrom: 'board_doc_heads' | 'board_saves'; fallbackReason?: string }> {
  try {
    return { ...(await findDocsFromHeads(board, collection, opts)), servedFrom: 'board_doc_heads' }
  } catch (e) {
    const fallbackReason = e instanceof Error ? e.message.slice(0, 200) : String(e)
    console.warn(`[board-read] find_records fell back to board_saves: ${fallbackReason}`)
    return { ...(await findDocsFromSaves(board, collection, opts)), servedFrom: 'board_saves', fallbackReason }
  }
}

/** Read-only count that settles whether board_doc_heads holds one row per document: head rows against the distinct
 * (board, collection, doc_id) in board_saves. `missing` is the documents with no head row (a backfill or trigger gap);
 * `orphans` is head rows whose document no longer has a save. Both should be 0. */
export async function headsAudit(board?: string) {
  const b = board ? Prisma.sql`WHERE board = ${board}` : Prisma.empty
  const [r] = await db.$queryRaw<{ heads: bigint; docs: bigint; missing: bigint; orphans: bigint }[]>(Prisma.sql`
    WITH d AS (SELECT DISTINCT board, collection, doc_id FROM board_saves ${b}),
         h AS (SELECT board, collection, doc_id FROM board_doc_heads ${b})
    SELECT (SELECT count(*) FROM h) AS heads, (SELECT count(*) FROM d) AS docs,
      (SELECT count(*) FROM d WHERE NOT EXISTS (SELECT 1 FROM h WHERE h.board = d.board AND h.collection = d.collection AND h.doc_id = d.doc_id)) AS missing,
      (SELECT count(*) FROM h WHERE NOT EXISTS (SELECT 1 FROM d WHERE h.board = d.board AND h.collection = d.collection AND h.doc_id = d.doc_id)) AS orphans`)
  return { board: board ?? 'all', headRows: Number(r.heads), distinctDocsInSaves: Number(r.docs), missingHeads: Number(r.missing), orphanHeads: Number(r.orphans) }
}

type FindOpts = { query?: string; kind?: string; status?: string; limit?: number; cursor?: string }

/** Where-conditions shared by both reads; column names are the same in the heads table and in the saves subquery. */
function findConds(opts: FindOpts, idCol: Prisma.Sql) {
  const tokens = words(opts.query ?? '')
  const kind = opts.kind?.trim().toLowerCase()
  const status = opts.status?.trim().toLowerCase()
  const cur = decodeCursor(opts.cursor)
  const conds: Prisma.Sql[] = []
  if (kind) conds.push(Prisma.sql`lower(coalesce(kind, '')) = ${kind}`)
  if (status) conds.push(Prisma.sql`lower(coalesce(status, '')) = ${status}`)
  if (cur) conds.push(Prisma.sql`(received_at, ${idCol}) < (${new Date(cur.at)}::timestamp, ${cur.id})`)
  for (const t of tokens) {
    const like = `%${t}%`
    conds.push(Prisma.sql`(doc_id ILIKE ${like} OR title ILIKE ${like} OR path ILIKE ${like} OR body ILIKE ${like})`)
  }
  return { tokens, conds, where: conds.length ? Prisma.sql`WHERE ${Prisma.join(conds, ' AND ')}` : Prisma.empty }
}

function finishFind(heads: (DocHead & { id: string })[], tokens: string[], limit: number, opts: FindOpts) {
  const more = tokens.length === 0 && heads.length > limit
  const page = more ? heads.slice(0, limit) : heads
  noteReadBytes('find_records', page.reduce((n, h) => n + Buffer.byteLength(h.body ?? '', 'utf8'), 0))
  const matched = matchDocs(page.map(({ id, ...h }) => h), { ...opts, limit })
  const capped = capByBytes(matched)
  const last = page[page.length - 1]
  // A ranked answer (query words) is not in keyset order, so only an unranked page continues by cursor.
  const next = tokens.length === 0 && (more || capped.truncated) && last ? encodeCursor({ at: new Date(last.receivedAt as Date | string).toISOString(), id: last.id }) : null
  return { hits: capped.rows, truncated: capped.truncated || more, next }
}

/** One indexed read of the small head rows; the database filters and cuts. */
async function findDocsFromHeads(board: string, collection: string, opts: FindOpts) {
  const limit = capRows(opts.limit)
  const { tokens, where } = findConds(opts, Prisma.sql`save_id`)
  const take = tokens.length === 0 ? limit + 1 : MATCH_CAP
  const heads = await db.$queryRaw<(DocHead & { id: string })[]>(Prisma.sql`
    SELECT save_id AS id, doc_id AS "docId", title, path, kind, status, body, received_at AS "receivedAt" FROM (
      SELECT save_id, doc_id, title, path, kind, status, body_head AS body, received_at
      FROM board_doc_heads WHERE board = ${board} AND collection = ${collection}) h
    ${where} ORDER BY received_at DESC, save_id DESC LIMIT ${take}::int`)
  return finishFind(heads, tokens, limit, opts)
}

/** The fallback: the same answer from board_saves itself (slower, detoasts each latest document). */
async function findDocsFromSaves(board: string, collection: string, opts: FindOpts) {
  // Pass 1 filters in the database and answers heads WITHOUT the body: the first version of this read sent the first
  // 4,000 characters of every document in the collection (6.24 MB on 2026-12-07) and Prisma Accelerate refused it
  // (P6009). Query words become ILIKE tests (a word is letters and digits, so a substring hit is always inside a word,
  // the same test matchDocs makes), and kind and status filter on the latest version of each document.
  const limit = capRows(opts.limit)
  const { tokens, where } = findConds(opts, Prisma.sql`id`)
  const take = tokens.length === 0 ? limit + 1 : MATCH_CAP
  const heads = await db.$queryRaw<(Omit<DocHead, 'body'> & { id: string })[]>(Prisma.sql`
    SELECT id, doc_id AS "docId", title, path, kind, status, received_at AS "receivedAt" FROM (
      SELECT DISTINCT ON (doc_id) id, doc_id, data->>'title' AS title, data->>'path' AS path,
        data->>'kind' AS kind, data->>'status' AS status, left(data->>'body', ${BODY_HEAD_CHARS}::int) AS body, received_at
      FROM board_saves WHERE board = ${board} AND collection = ${collection}
      ORDER BY doc_id, received_at DESC, id DESC) latest
    ${where} ORDER BY received_at DESC, id DESC LIMIT ${take}::int`)
  // Pass 2 reads the body starts of the survivors only, in batches that stay far under 5 MB.
  const more = tokens.length === 0 && heads.length > limit
  const page = more ? heads.slice(0, limit) : heads
  const bodies = new Map<string, string | null>()
  for (let i = 0; i < page.length; i += 200) {
    const ids = page.slice(i, i + 200).map((h) => h.id)
    const rows = await db.$queryRaw<{ id: string; body: string | null }[]>(Prisma.sql`
      SELECT id, left(data->>'body', ${BODY_HEAD_CHARS}::int) AS body FROM board_saves WHERE id IN (${Prisma.join(ids)})`)
    for (const r of rows) bodies.set(r.id, r.body)
  }
  return finishFind(heads.map((h) => ({ ...h, body: bodies.get(h.id) ?? null })), tokens, limit, opts)
}

const MATCH_CAP = 500

export async function lastPull(board: string) {
  return db.boardPull.findFirst({ where: { board }, orderBy: { at: 'desc' }, select: { at: true, record: true } })
}

/**
 * Saves still waiting for the pull to record them: the earliest one's receivedAt and how many there are. A save the
 * pull held on purpose (POST with held: true leaves recordedAt empty and writes a record) waits for a session's own
 * step, not for the next pull, so it is counted apart and never makes the board's "waited for main" warning.
 */
export async function unrecordedSaves(board: string) {
  const where = { board, recordedAt: null, record: null }
  const [oldest, count, held] = await Promise.all([
    db.boardSave.findFirst({ where, orderBy: { receivedAt: 'asc' }, select: { receivedAt: true } }),
    db.boardSave.count({ where }),
    db.boardSave.count({ where: { board, recordedAt: null, record: { not: null } } }),
  ])
  return { oldestReceivedAt: oldest?.receivedAt ?? null, count, held }
}

/** Saves still within this many ms of arriving are sent again on the next ask: a save whose transaction began earlier
 * can commit after a later number is read, and a cursor that skipped past it would lose it. The page applies a save
 * only when its number is newer than what it holds for that document, so sending one twice changes nothing. */
export const SETTLE_MS = 10_000
export const CHANGES_LIMIT = 200

/** `at` is when the store received the save: the only clock a record has, since records keep no time of their own. */
export type Change = { seq: number; collection: string; docId: string; data: Record<string, unknown>; at: string }

/**
 * The change log (live board step 2): every save on a board after number `after`, oldest first, at most `limit`, and
 * the number to ask from next. `next` moves past a save only once it has settled (SETTLE_MS), so recent saves come again
 * until then; `more` says the limit cut the answer and the caller should ask again at once.
 */
export async function changesAfter(board: string, after: number, opts: { limit?: number; now?: number } = {}) {
  const limit = opts.limit ?? CHANGES_LIMIT, now = opts.now ?? Date.now()
  const rows = await db.boardSave.findMany({
    where: { board, seq: { gt: BigInt(after) } }, orderBy: { seq: 'asc' }, take: limit,
    select: { seq: true, collection: true, docId: true, data: true, receivedAt: true },
  })
  return foldChanges(rows, after, limit, now)
}

/** The pure half of changesAfter, exported for the test. */
export function foldChanges(rows: { seq: bigint | number; collection: string; docId: string; data: unknown; receivedAt: Date }[],
                            after: number, limit: number, now: number) {
  let next = after, settled = true
  const changes: Change[] = rows.map((r) => {
    const seq = Number(r.seq)
    if (settled && now - r.receivedAt.getTime() >= SETTLE_MS) next = seq
    else settled = false
    return { seq, collection: r.collection, docId: r.docId, data: r.data as Record<string, unknown>, at: r.receivedAt.toISOString() }
  })
  return { changes, next, more: rows.length >= limit && settled }
}

/** Where a full read starts the log (0 when empty): the newest number that has settled (SETTLE_MS), taken before the
 * documents are read, so the changes after it cover every save the read could have missed. */
export async function settledSeq(board: string, now = Date.now()): Promise<number> {
  const r = await db.boardSave.findFirst({ where: { board, receivedAt: { lt: new Date(now - SETTLE_MS) } },
    orderBy: { seq: 'desc' }, select: { seq: true } })
  return r ? Number(r.seq) : 0
}

/** Current research records, including legacy drafts whose title is only in the Markdown body. */
export type ResearchHit = { id: string; title: string; status: string | null; excerpt: string | null; score: number
  answer?: string | null; supersededBy?: string | null }
export async function findResearch(query: string, limit: number, offset: number, client: Pick<typeof db, '$queryRaw'> = db) {
  return client.$queryRaw<ResearchHit[]>`
    WITH heads AS (
      SELECT DISTINCT ON (doc_id) doc_id, data
      FROM board_saves WHERE board = 'council' AND collection = 'records'
      ORDER BY doc_id, received_at DESC, id DESC
    ), references_by_study AS (
      SELECT data->>'researchId' AS study, string_agg(concat_ws(' ', data->>'title', data->>'classification',
        data->>'strands', data->>'milestones', data->>'decisions'), ' ') AS terms
      FROM heads WHERE data->>'recordType' IN ('visual-reference', 'model-reference') GROUP BY 1
    ), studies AS (
      SELECT doc_id,
        coalesce(nullif(data->>'title', ''), nullif(ltrim(split_part(data->>'body', chr(10), 1), '# '), ''), doc_id) AS title,
        data->>'status' AS status, data->>'body' AS body,
        nullif(data->>'answer', '') AS answer, nullif(data->>'supersededBy', '') AS heir,
        setweight(to_tsvector('english', concat_ws(' ', data->>'title', doc_id, data->>'aliases')), 'A')
        || setweight(to_tsvector('english', concat_ws(' ', data->>'tags', data->>'strand', data->>'strands',
             data->>'concepts', data->>'relatedConcepts', data->>'answer', terms)), 'B')
        || setweight(to_tsvector('english', coalesce(data->>'body', '')), 'C') AS document
      FROM heads LEFT JOIN references_by_study ON study = doc_id
      WHERE data->>'kind' = 'research'
        AND coalesce(data->>'recordType', '') NOT IN ('visual-reference', 'model-reference', 'foundry-file', 'foundry-artifact-manifest')
    ), words AS (
      SELECT to_tsquery('simple', coalesce(string_agg(quote_literal(word), ' | '), '')) AS query
      FROM unnest(tsvector_to_array(to_tsvector('english', ${query}))) AS word
    )
    SELECT doc_id AS id, left(title, 300) AS title, status, left(body, 360) AS excerpt,
      -- A replaced study stays findable and sinks below whatever replaced it.
      ts_rank(document, words.query) * (CASE WHEN heir IS NULL THEN 1 ELSE 0.2 END) AS score,
      answer, heir AS "supersededBy"
    FROM studies CROSS JOIN words
    WHERE ${query} = '' OR document @@ words.query
    ORDER BY score DESC, lower(left(title, 300)), doc_id
    LIMIT ${limit} OFFSET ${offset}`
}

/** The foundry files deposited against a research record (foundry_file_finalize), newest record id order. */
export async function listResearchFiles(researchId: string, limit: number) {
  return db.$queryRaw<{ id: string }[]>`
    SELECT doc_id AS id FROM (
      SELECT DISTINCT ON (doc_id) doc_id, data FROM board_saves
      WHERE board = 'council' AND collection = 'records' AND doc_id LIKE 'foundry-file-%'
      ORDER BY doc_id, received_at DESC, id DESC
    ) heads
    WHERE data->>'recordType' = 'foundry-file' AND data->>'researchId' = ${researchId}
    ORDER BY doc_id LIMIT ${limit}`
}

/** The references a research record carries: its images and its 3D models. A model is listed beside a picture so a client
 * discovers everything attached to the study before it asks for the bytes. */
export async function listResearchReferences(researchId: string, limit: number, offset: number) {
  return db.$queryRaw<{ id: string; data: Record<string, unknown> }[]>`
    SELECT doc_id AS id, data FROM (
      SELECT DISTINCT ON (doc_id) doc_id, data FROM board_saves
      WHERE board = 'council' AND collection = 'records'
      ORDER BY doc_id, received_at DESC, id DESC
    ) heads
    WHERE coalesce(data->>'recordType', '') IN ('visual-reference', 'model-reference')
      AND data->>'researchId' = ${researchId}
    ORDER BY doc_id LIMIT ${limit} OFFSET ${offset}`
}
