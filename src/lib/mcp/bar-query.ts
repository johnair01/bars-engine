/**
 * @file BAR Query Foundry 001: read-only, temporal BAR discovery for the Council MCP.
 * @description Three tools (list_bars, search_bars, get_bar) over the two places a BAR lives today:
 *   - native BARs: rows of `custom_bars` (Prisma CustomBar), the player-facing BAR, and
 *   - research-backed candidates: council store records of kind `research` or `bar` (board_doc_heads), which
 *     Wendell ruled are a specialization of the BAR (council tickets cmxflm10h, cmxfll8va; bars-engine #1312, #1314).
 * Nothing here writes, migrates or infers: a timestamp is the column's own value or it is null with its source named;
 * a link is a column's own pointer or it is listed as a gap. Native and candidate are always labelled apart.
 * Spec, tool schemas and receipt are store records (council store-first rule): bar-query-foundry-001-spec,
 * bar-query-foundry-001-tool-schemas, bar-query-foundry-001-receipt.
 */
import { Prisma } from '@prisma/client'

/** Stored record kinds that count as BARs. Mirrors RECORD_PARENT_KIND / kindsAs('bar') in #1314; switch to it once #1314 ships. */
export const BAR_RECORD_KINDS = ['research', 'bar'] as const
export const MAX_LIMIT = 100
export const DEFAULT_LIMIT = 20
const LIST_EXCERPT = 280
const BOARD = 'council'
const RECORDS = 'records'

export type Viewer = { kind: 'agent' } | { kind: 'player'; playerId: string }
export type SourceFilter = 'native' | 'research_candidate' | 'all'

export type Range = { from: Date | null; to: Date | null; timeZone: string | null; label: string }

// ---- range ---------------------------------------------------------------------------------------------------------

/** The UTC instant at which `ymd` (YYYY-MM-DD) begins in an IANA zone, DST-aware. */
export function zonedStartUtc(ymd: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) throw new BarQueryError(`${ymd}: a date is YYYY-MM-DD`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const guess = Date.UTC(y, mo - 1, d)
  // The zone's offset at an instant, read back from Intl; two passes settle across a DST edge.
  const offsetAt = (t: number): number => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(t)).map((x) => [x.type, x.value]))
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - t
  }
  let t = guess - offsetAt(guess)
  t = guess - offsetAt(t)
  return new Date(t)
}

export class BarQueryError extends Error {}

const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}T/.test(s)

/**
 * A window is [from, to): from inclusive, to exclusive. Give either instants (`from`, `to`, ISO 8601 with an offset or
 * Z) or whole days in a zone (`fromDate`, `toDate` YYYY-MM-DD with `timeZone`; toDate is the LAST day, included).
 */
export function resolveRange(args: Record<string, unknown>): Range {
  const str = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim() : null)
  const tz = str('timeZone')
  if (tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }) } catch { throw new BarQueryError(`${tz}: not an IANA time zone`) } }
  let from: Date | null = null
  let to: Date | null = null
  const fromDate = str('fromDate'); const toDate = str('toDate'); const f = str('from'); const t = str('to')
  if ((fromDate || toDate) && (f || t)) throw new BarQueryError('give from/to instants or fromDate/toDate days, not both')
  if (fromDate || toDate) {
    if (!tz) throw new BarQueryError('fromDate/toDate are days in a zone: give timeZone, e.g. America/Los_Angeles')
    if (fromDate) from = zonedStartUtc(fromDate, tz)
    if (toDate) {
      const [ty, tm, td] = toDate.split('-').map(Number)
      const next = new Date(Date.UTC(ty, tm - 1, td) + 86_400_000)
      to = zonedStartUtc(next.toISOString().slice(0, 10), tz)
    }
  } else {
    for (const [k, v] of [['from', f], ['to', t]] as const) {
      if (!v) continue
      if (!isIso(v) || Number.isNaN(Date.parse(v))) throw new BarQueryError(`${k}: an ISO 8601 instant, e.g. 2026-12-03T00:00:00-08:00`)
      if (!/(Z|[+-]\d{2}:?\d{2})$/.test(v)) throw new BarQueryError(`${k}: name the offset or Z; an instant with no zone is a guess`)
      if (k === 'from') from = new Date(v); else to = new Date(v)
    }
  }
  if (from && to && from >= to) throw new BarQueryError('the window is empty: from must be before to')
  const label = `[${from ? from.toISOString() : '-inf'}, ${to ? to.toISOString() : '+inf'}) UTC${tz ? `, asked as days in ${tz}` : ''}`
  return { from, to, timeZone: tz, label }
}

// ---- views ---------------------------------------------------------------------------------------------------------

export const nativeId = (id: string) => `bar:native:${id}`
export const researchId = (docId: string) => `bar:research:${docId}`

type NativeRow = {
  id: string; title: string; description: string; type: string; status: string; visibility: string; createdAt: Date
  creatorId: string; claimedById: string | null; archivedAt: Date | null; isSystem: boolean; isExemplar: boolean
  campaignRef: string | null; parentId: string | null; rootId: string | null; collapsedFromQuestId: string | null
  sourceBarId: string | null; forkedFromId: string | null; mergedIntoId: string | null; lensId: string | null
  lensGoalId: string | null; gardenId: string | null; questSource: string | null; evidenceKind: string | null
  source321SessionId: string | null; proposedByAgentId: string | null; gmFace: string | null; hexagramId: number | null
  twineStoryId: string | null; inviteId: string | null; collapsedFromInstanceId: string | null
  strandMetadata?: string | null
}

export const NATIVE_SELECT = {
  id: true, title: true, description: true, type: true, status: true, visibility: true, createdAt: true, creatorId: true,
  claimedById: true, archivedAt: true, isSystem: true, isExemplar: true, campaignRef: true, parentId: true, rootId: true,
  collapsedFromQuestId: true, sourceBarId: true, forkedFromId: true, mergedIntoId: true, lensId: true, lensGoalId: true,
  gardenId: true, questSource: true, evidenceKind: true, source321SessionId: true, proposedByAgentId: true, gmFace: true,
  hexagramId: true, twineStoryId: true, inviteId: true, collapsedFromInstanceId: true, strandMetadata: true,
} as const

/**
 * Collective provenance rule (NPG-10): a public BAR read by another viewer (an agent, or a player who is not the creator)
 * shows provenance from its publish time only. `publishedAt` is kept; every field recording earlier history is dropped.
 * The creator's own view keeps the whole provenance.
 */
export const COLLECTIVE_PROVENANCE_RULE = {
  kept: ['publishedAt'],
  dropped: [
    'questSource', 'evidenceKind', 'source321SessionId', 'proposedByAgentId', 'sourceBarId', 'forkedFromId', 'isSystem',
  ],
} as const

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
const compact = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>

/** What a native BAR links to by its own columns, and what it lacks. Never inferred. */
export function nativeLinkage(r: NativeRow) {
  const campaign = compact({ campaignRef: r.campaignRef, collapsedFromInstanceId: r.collapsedFromInstanceId, inviteId: r.inviteId })
  const quest = compact({
    parentId: r.parentId, rootId: r.rootId, collapsedFromQuestId: r.collapsedFromQuestId, sourceBarId: r.sourceBarId,
    forkedFromId: r.forkedFromId, mergedIntoId: r.mergedIntoId, lensGoalId: r.lensGoalId, gardenId: r.gardenId,
  })
  const gaps: string[] = []
  if (!r.campaignRef && !r.collapsedFromInstanceId) gaps.push('no_campaign_pointer')
  if (r.type === 'quest' && !r.parentId && !r.rootId && !r.lensGoalId) gaps.push('quest_without_parent_root_or_goal')
  return { campaign, quest, gaps }
}

/** A stored publish time from strand metadata's provenance, when one is held. */
function metadataPublishedAt(strandMetadata: string | null | undefined): string | null {
  if (!strandMetadata) return null
  try {
    const parsed = JSON.parse(strandMetadata) as { provenance?: { publishedAt?: unknown } }
    const at = parsed?.provenance?.publishedAt
    return typeof at === 'string' && at.trim() ? at : null
  } catch {
    return null
  }
}

/** The whole native provenance, with publishedAt for a public BAR (stored publish time, else createdAt). */
function wholeProvenance(r: NativeRow): Record<string, unknown> {
  return compact({
    questSource: r.questSource, evidenceKind: r.evidenceKind, source321SessionId: r.source321SessionId,
    proposedByAgentId: r.proposedByAgentId, sourceBarId: r.sourceBarId, forkedFromId: r.forkedFromId, isSystem: r.isSystem,
    publishedAt: r.visibility === 'public' ? (metadataPublishedAt(r.strandMetadata) ?? iso(r.createdAt)) : null,
  })
}

/** The collective view of a public BAR: provenance starts at its publish time; earlier history is dropped. */
export function collectiveProvenance(r: NativeRow): Record<string, unknown> {
  const provenance = wholeProvenance(r)
  const projected: Record<string, unknown> = {}
  for (const field of COLLECTIVE_PROVENANCE_RULE.kept) {
    const value = provenance[field] ?? (field === 'publishedAt' ? iso(r.createdAt) : null)
    if (value !== null && value !== undefined) projected[field] = value
  }
  for (const field of COLLECTIVE_PROVENANCE_RULE.dropped) delete projected[field]
  return projected
}

export function nativeView(r: NativeRow, full: boolean, viewer: Viewer) {
  const description = full || r.description.length <= LIST_EXCERPT ? r.description : `${r.description.slice(0, LIST_EXCERPT)}…`
  const isCreator = viewer.kind === 'player' && viewer.playerId === r.creatorId
  const collective = r.visibility === 'public' && !isCreator
  return {
    id: nativeId(r.id),
    source: 'native' as const,
    isNativeBar: true,
    subtype: r.type,
    isQuest: r.type === 'quest',
    title: r.title,
    description,
    descriptionTruncated: description !== r.description,
    createdAt: iso(r.createdAt),
    createdAtSource: 'custom_bars.createdAt (UTC)',
    windowAt: iso(r.createdAt),
    windowAtField: 'createdAt',
    updatedAt: null,
    updatedAtSource: 'absent: custom_bars has no updatedAt column; none is invented',
    status: r.status,
    archivedAt: iso(r.archivedAt),
    visibility: r.visibility,
    owner: viewer.kind === 'agent' || (viewer.kind === 'player' && viewer.playerId === r.creatorId) ? { creatorId: r.creatorId, claimedById: r.claimedById } : { creatorId: null },
    provenance: collective ? collectiveProvenance(r) : wholeProvenance(r),
    qualification: {
      state: 'not_recorded',
      note: 'native BARs carry no qualification column; isExemplar and status are shown as stored',
      isExemplar: r.isExemplar,
    },
    linkage: nativeLinkage(r),
  }
}

type HeadRow = { docId: string; saveId: string; title: string | null; path: string | null; kind: string | null; status: string | null; body: string | null; receivedAt: Date }

const TICKET_RE = /\b[Tt]icket\s+`?(cm[a-z0-9]{20,})`?/g
export function ticketRefs(text: string | null): string[] {
  if (!text) return []
  return [...new Set([...text.matchAll(TICKET_RE)].map((m) => m[1]))]
}

export function researchView(h: HeadRow, bodyFull: string | null = null) {
  const body = bodyFull ?? h.body ?? ''
  const excerpt = bodyFull !== null ? bodyFull : body.replace(/\s+/g, ' ').trim().slice(0, LIST_EXCERPT)
  const refs = ticketRefs(body)
  return {
    id: researchId(h.docId),
    source: 'research_candidate' as const,
    isNativeBar: false,
    subtype: h.kind ?? 'research',
    parentKind: 'bar',
    title: h.title,
    path: h.path,
    [bodyFull !== null ? 'body' : 'excerpt']: excerpt,
    createdAt: null,
    createdAtSource: 'absent: board_doc_heads keeps only the latest version, so the first save time is not held here; none is invented',
    updatedAt: iso(h.receivedAt),
    updatedAtSource: 'board_doc_heads.received_at (UTC): when the store received the latest version, not an authored date',
    windowAt: iso(h.receivedAt),
    windowAtField: 'received_at',
    status: h.status,
    visibility: 'council_store',
    owner: { creatorId: null },
    provenance: { storePath: h.path, saveId: h.saveId },
    qualification: { state: h.status ?? 'not_recorded', source: 'record.status as stored' },
    linkage: {
      campaign: {},
      quest: {},
      ticketRefs: { values: refs, source: 'text_match_in_body', authoritative: false },
      gaps: ['no_structured_campaign_link', 'no_structured_quest_link', ...(refs.length ? [] : ['no_ticket_reference_in_text'])],
    },
  }
}

// ---- cursors -------------------------------------------------------------------------------------------------------

type Mark = { at: string; id: string }
type Cur = { n?: Mark; r?: Mark }
const enc = (c: Cur) => Buffer.from(JSON.stringify(c)).toString('base64url')
function dec(s: unknown): Cur {
  if (typeof s !== 'string' || !s) return {}
  try {
    const c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Cur
    const ok = (m?: Mark) => !m || (typeof m.at === 'string' && typeof m.id === 'string' && !Number.isNaN(Date.parse(m.at)))
    if (!ok(c.n) || !ok(c.r)) throw new Error('shape')
    return c
  } catch { throw new BarQueryError('cursor: not one this tool returned') }
}

// ---- queries -------------------------------------------------------------------------------------------------------

export type Deps = {
  customBar: {
    findMany(a: Record<string, unknown>): Promise<NativeRow[]>
    count(a: Record<string, unknown>): Promise<number>
    groupBy(a: Record<string, unknown>): Promise<{ type: string; _count: { _all: number } }[]>
    findFirst(a: Record<string, unknown>): Promise<NativeRow | null>
  }
  $queryRaw<T>(q: Prisma.Sql): Promise<T>
  latestBody?: (docId: string) => Promise<{ body: string | null; title: string | null; path: string | null; kind: string | null; status: string | null } | null>
}

export type Filters = {
  source: SourceFilter; range: Range; query: string[]; subtype?: string; status?: string
  includePrivate: boolean; viewer: Viewer
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Where the viewer may look. A player sees public BARs and their own; the agent key sees public ones unless it asks. */
export function nativeAccess(f: Pick<Filters, 'viewer' | 'includePrivate'>): Record<string, unknown> {
  if (f.viewer.kind === 'player') return { OR: [{ visibility: 'public' }, { creatorId: f.viewer.playerId }] }
  return f.includePrivate ? {} : { visibility: 'public' }
}

function nativeWhere(f: Filters, cur?: Mark): Record<string, unknown> {
  const and: Record<string, unknown>[] = [nativeAccess(f)]
  if (f.range.from || f.range.to) and.push({ createdAt: { ...(f.range.from ? { gte: f.range.from } : {}), ...(f.range.to ? { lt: f.range.to } : {}) } })
  if (f.subtype) and.push({ type: f.subtype })
  if (f.status) and.push({ status: f.status })
  for (const w of f.query) and.push({ OR: [{ title: { contains: w, mode: 'insensitive' } }, { description: { contains: w, mode: 'insensitive' } }] })
  if (cur) { const at = new Date(cur.at); and.push({ OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: cur.id } }] }) }
  return { AND: and }
}

function researchConds(f: Filters, cur?: Mark): Prisma.Sql[] {
  const conds: Prisma.Sql[] = [Prisma.sql`board = ${BOARD}`, Prisma.sql`collection = ${RECORDS}`,
    Prisma.sql`lower(coalesce(kind, '')) IN (${Prisma.join([...BAR_RECORD_KINDS])})`]
  if (f.range.from) conds.push(Prisma.sql`received_at >= ${f.range.from}::timestamp`)
  if (f.range.to) conds.push(Prisma.sql`received_at < ${f.range.to}::timestamp`)
  if (f.status) conds.push(Prisma.sql`lower(coalesce(status, '')) = ${f.status.toLowerCase()}`)
  if (f.subtype) conds.push(Prisma.sql`lower(coalesce(kind, '')) = ${f.subtype.toLowerCase()}`)
  for (const w of f.query) {
    const like = `%${w}%`
    conds.push(Prisma.sql`(doc_id ILIKE ${like} OR title ILIKE ${like} OR path ILIKE ${like} OR body_head ILIKE ${like})`)
  }
  if (cur) conds.push(Prisma.sql`(received_at, save_id) < (${new Date(cur.at)}::timestamp, ${cur.id})`)
  return conds
}

async function researchPage(deps: Deps, f: Filters, limit: number, cur?: Mark): Promise<(HeadRow & { __save: string })[]> {
  const where = Prisma.join(researchConds(f, cur), ' AND ')
  const rows = await deps.$queryRaw<{ saveId: string; docId: string; title: string | null; path: string | null; kind: string | null; status: string | null; body: string | null; receivedAt: Date }[]>(Prisma.sql`
    SELECT save_id AS "saveId", doc_id AS "docId", title, path, kind, status, body_head AS body, received_at AS "receivedAt"
    FROM board_doc_heads WHERE ${where} ORDER BY received_at DESC, save_id DESC LIMIT ${limit}::int`)
  return rows.map((r) => ({ ...r, __save: r.saveId }))
}

async function researchCount(deps: Deps, f: Filters): Promise<{ total: number; withTicketText: number }> {
  const where = Prisma.join(researchConds(f), ' AND ')
  const [r] = await deps.$queryRaw<{ total: bigint; t: bigint }[]>(Prisma.sql`
    SELECT count(*)::bigint AS total, count(*) FILTER (WHERE body_head ~* 'ticket[[:space:]]+.?cm[a-z0-9]{20,}')::bigint AS t
    FROM board_doc_heads WHERE ${where}`)
  return { total: Number(r?.total ?? 0), withTicketText: Number(r?.t ?? 0) }
}

async function nativeCounts(deps: Deps, f: Filters) {
  const where = nativeWhere(f)
  const [total, byType, withCampaignRef, withParentOrRoot, archived, bare] = await Promise.all([
    deps.customBar.count({ where }),
    deps.customBar.groupBy({ by: ['type'], where, _count: { _all: true } }),
    deps.customBar.count({ where: { AND: [where, { campaignRef: { not: null } }] } }),
    deps.customBar.count({ where: { AND: [where, { OR: [{ parentId: { not: null } }, { rootId: { not: null } }] }] } }),
    deps.customBar.count({ where: { AND: [where, { archivedAt: { not: null } }] } }),
    deps.customBar.count({ where: { AND: [where, { campaignRef: null, collapsedFromInstanceId: null, parentId: null, rootId: null }] } }),
  ])
  return {
    total,
    byType: Object.fromEntries(byType.map((g) => [g.type, g._count._all]).sort(([a], [b]) => String(a).localeCompare(String(b)))),
    linkage: { withCampaignRef, withParentOrRoot, withNoCampaignOrParentPointer: bare },
    archived,
  }
}

export function parseFilters(args: Record<string, unknown>, viewer: Viewer, requireQuery = false): Filters {
  const range = resolveRange(args)
  const srcRaw = typeof args.source === 'string' ? args.source : 'all'
  if (!['native', 'research_candidate', 'all'].includes(srcRaw)) throw new BarQueryError('source: native, research_candidate or all')
  let source = srcRaw as SourceFilter
  const query = words(typeof args.query === 'string' ? args.query : '')
  if (requireQuery && query.length === 0) throw new BarQueryError('search_bars needs query: words from a BAR title or text')
  const wantsPrivate = args.includePrivate === true
  if (wantsPrivate && viewer.kind === 'player') throw new BarQueryError('includePrivate is for the council key; a player already sees their own private BARs')
  // Research candidates live in the council store, not in a player's vault: a player grant never reads them.
  if (viewer.kind === 'player') {
    if (source === 'research_candidate') throw new BarQueryError('research candidates are council records; this connection reads native BARs only')
    source = 'native'
  }
  const s = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim() : undefined)
  return { source, range, query, subtype: s('subtype'), status: s('status'), includePrivate: wantsPrivate, viewer }
}

const sortKey = (a: { at: string; id: string }, b: { at: string; id: string }) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1)

/** list_bars and search_bars: one page of the merged, newest-first stream, plus exact counts for the whole window. */
export async function listBars(deps: Deps, f: Filters, rawLimit: unknown, cursor: unknown) {
  const limit = Math.max(1, Math.min(typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : DEFAULT_LIMIT, MAX_LIMIT))
  const cur = dec(cursor)
  const wantNative = f.source !== 'research_candidate'
  const wantResearch = f.source !== 'native'
  const [nRows, rRows, nCounts, rCounts] = await Promise.all([
    wantNative ? deps.customBar.findMany({ where: nativeWhere(f, cur.n), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1, select: NATIVE_SELECT }) : [],
    wantResearch ? researchPage(deps, f, limit + 1, cur.r) : [],
    wantNative ? nativeCounts(deps, f) : null,
    wantResearch ? researchCount(deps, f) : null,
  ])
  type Item = { at: string; id: string; src: 'n' | 'r'; view: Record<string, unknown> }
  const items: Item[] = [
    ...nRows.map((r): Item => ({ at: r.createdAt.toISOString(), id: r.id, src: 'n', view: nativeView(r, false, f.viewer) })),
    ...rRows.map((h): Item => ({ at: new Date(h.receivedAt).toISOString(), id: h.__save, src: 'r', view: researchView(h) })),
  ]
  // Each source is already newest-first; merging by (instant, stable id) keeps one global order across the two.
  items.sort((a, b) => sortKey({ at: a.at, id: `${a.src}${a.id}` }, { at: b.at, id: `${b.src}${b.id}` }))
  const page = items.slice(0, limit)
  const next: Cur = { ...cur }
  for (const it of page) next[it.src === 'n' ? 'n' : 'r'] = { at: it.at, id: it.id }
  const hasMore = items.length > limit
  const counts = {
    window: f.range.label,
    native: nCounts,
    researchCandidates: rCounts,
    total: (nCounts?.total ?? 0) + (rCounts?.total ?? 0),
    note: 'exact for the whole window and filters, independent of the cursor; native and candidate are never summed into one BAR kind',
  }
  const hidden = f.viewer.kind === 'agent' && wantNative && !f.includePrivate
    ? await deps.customBar.count({ where: { AND: [nativeWhere({ ...f, includePrivate: true, viewer: { kind: 'agent' } }), { NOT: { visibility: 'public' } }] } })
    : null
  return {
    window: f.range.label,
    source: f.source,
    order: 'newest first by windowAt (native createdAt, candidate received_at); ties by stable id',
    count: page.length,
    items: page.map((i) => i.view),
    counts,
    privateNativeHidden: hidden,
    pagination: { limit, hasMore, nextCursor: hasMore ? enc(next) : null },
  }
}

/** One BAR by stable id (`bar:native:<id>`, `bar:research:<docId>`, or a bare native id). A BAR the viewer may not see is "not found". */
export async function getBar(deps: Deps, rawId: unknown, viewer: Viewer, includePrivate: boolean) {
  const id = typeof rawId === 'string' ? rawId.trim() : ''
  if (!id) throw new BarQueryError('get_bar needs id: bar:native:<id> or bar:research:<docId>')
  if (id.startsWith('bar:research:')) {
    if (viewer.kind === 'player') throw new BarQueryError('not found')
    const docId = id.slice('bar:research:'.length)
    const [head] = await deps.$queryRaw<{ saveId: string; docId: string; title: string | null; path: string | null; kind: string | null; status: string | null; body: string | null; receivedAt: Date }[]>(Prisma.sql`
      SELECT save_id AS "saveId", doc_id AS "docId", title, path, kind, status, body_head AS body, received_at AS "receivedAt"
      FROM board_doc_heads WHERE board = ${BOARD} AND collection = ${RECORDS} AND doc_id = ${docId}
        AND lower(coalesce(kind, '')) IN (${Prisma.join([...BAR_RECORD_KINDS])})
      ORDER BY received_at DESC, save_id DESC LIMIT 1`)
    if (!head) throw new BarQueryError('not found')
    const full = deps.latestBody ? await deps.latestBody(docId) : null
    return researchView(head, full?.body ?? head.body ?? '')
  }
  const nativeIdValue = id.startsWith('bar:native:') ? id.slice('bar:native:'.length) : id
  const row = await deps.customBar.findFirst({ where: { AND: [{ id: nativeIdValue }, nativeAccess({ viewer, includePrivate })] }, select: NATIVE_SELECT })
  if (!row) throw new BarQueryError('not found')
  return nativeView(row, true, viewer)
}

// ---- tool definitions ----------------------------------------------------------------------------------------------

const WINDOW_PROPS = {
  from: { type: 'string', description: 'Window start, inclusive: ISO 8601 with an offset or Z, e.g. 2026-12-03T00:00:00-08:00.' },
  to: { type: 'string', description: 'Window end, EXCLUSIVE: ISO 8601 with an offset or Z.' },
  fromDate: { type: 'string', description: 'First day, YYYY-MM-DD, in timeZone. Use instead of from/to.' },
  toDate: { type: 'string', description: 'LAST day included, YYYY-MM-DD, in timeZone. fromDate 2026-12-03 and toDate 2026-12-09 in America/Los_Angeles is Dec 3 00:00 to Dec 9 24:00 Pacific.' },
  timeZone: { type: 'string', description: 'IANA zone for fromDate/toDate, e.g. America/Los_Angeles.' },
  source: { type: 'string', enum: ['native', 'research_candidate', 'all'], description: 'native = custom_bars rows. research_candidate = council store records of kind research or bar. Default all (two labelled streams, one order).' },
  subtype: { type: 'string', description: 'Native: the BAR type (quest, vibe, bar, charge_capture…). Candidate: the record kind (research, bar).' },
  status: { type: 'string', description: 'Exact status as stored.' },
  includePrivate: { type: 'boolean', description: 'Council key only: also read native BARs whose visibility is not public. Default false.' },
  limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `Page size, default ${DEFAULT_LIMIT}.` },
  cursor: { type: 'string', description: 'nextCursor from the previous page. Counts do not depend on it.' },
}

export const BAR_QUERY_TOOLS = [
  {
    name: 'list_bars',
    title: 'List BARs in a time window',
    description: 'Read-only. List BARs newest first with stable ids, typed subtype, createdAt/updatedAt in UTC (null when the store holds none, with the source named), status, visibility, provenance, qualification and campaign/quest links by pointer, plus exact counts for the whole window and a cursor. Native BARs and research-backed candidates are labelled apart and never merged into one kind. Nothing is migrated or invented.',
    inputSchema: { type: 'object', properties: WINDOW_PROPS },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'search_bars',
    title: 'Search BARs by words',
    description: 'Read-only. Like list_bars, but every query word must appear in a BAR title or text. Same window, filters, counts and cursor.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Words from the BAR title or text; all must match.' }, ...WINDOW_PROPS }, required: ['query'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_bar',
    title: 'Read one BAR',
    description: 'Read-only. One BAR by stable id (bar:native:<id> or bar:research:<docId>), whole text included. A BAR you may not see answers `not found`.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The stable id list_bars returned.' }, includePrivate: WINDOW_PROPS.includePrivate }, required: ['id'] },
    annotations: { readOnlyHint: true },
  },
] as const

export const BAR_QUERY_TOOL_NAMES: readonly string[] = BAR_QUERY_TOOLS.map((t) => t.name)

export async function callBarQueryTool(name: string, args: Record<string, unknown>, viewer: Viewer, deps: Deps): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  try {
    if (name === 'get_bar') return { ok: true, value: await getBar(deps, args.id, viewer, args.includePrivate === true && viewer.kind === 'agent') }
    const f = parseFilters(args, viewer, name === 'search_bars')
    return { ok: true, value: await listBars(deps, f, args.limit, args.cursor) }
  } catch (e) {
    if (e instanceof BarQueryError) return { ok: false, error: e.message }
    throw e
  }
}
