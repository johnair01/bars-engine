import 'server-only'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { ticketPages } from '@/lib/work/ticket-read'
import { latestDoc, latestDocs } from '@/lib/board/store'
import { merge, recordedAt, replacedBy, LISTS, type Resolved } from '@/lib/board/data'
import { lookUrl } from '@/lib/board/look-app/link'
import { whichHolds, type Entry } from '@/lib/board/blank/holds'
import { answerOf, type AnswerDoc, type RowDoc } from '@/lib/work/ticket'
import { memberRows, memberRowsOf } from './member-scope'
import { memberCanReadTicket, type CouncilMemberScope } from '@/lib/council/access'

/**
 * The board MCP's two read-only views of his answers: read_answers (what he said to each row, and when) and list_open
 * (what still waits on him, and what waits on a lane). Both read the store, never main's copy.
 */

export interface AnswerRead {
  id: string
  state: 'answered' | 'unsettled' | 'open' | 'unknown id'
  choice?: string
  label?: string
  steer?: string
  via?: string
  deferred?: boolean
  savedAt?: string
  /** Unsettled: the store holds answers that disagree and nothing says which came later. Every one is here; none is picked. */
  between?: Omit<AnswerRead, 'id' | 'state'>[]
}

type Opt = { v?: string; label?: string }

/** The option labels of a chosen answer, "A. Yes (recommended)" read as "Yes". */
export function labelsOf(row: RowDoc | null, answer: string): string {
  const opts = new Map(((row?.options ?? []) as Opt[]).map(o => [o.v, o.label ?? o.v ?? '']))
  return answer.split(',').map(a => a.trim()).filter(Boolean)
    .map(a => (opts.get(a) ?? a).replace(' (recommended)', '').replace(/^[A-Z]\. /, '')).join(' and ')
}

type Save = AnswerDoc & { deferred?: boolean; via?: string; status?: string }
type Settled = Record<string, unknown>

const fromSave = (save: Save, row: RowDoc | null): Omit<AnswerRead, 'id' | 'state'> => {
  const choice = answerOf(save) || (save.status ?? ''), steer = (save.steer ?? '').trim()
  return {
    choice, label: choice ? labelsOf(row, choice) : save.deferred ? 'Later' : 'Steer only',
    ...(steer ? { steer } : {}), ...(save.via ? { via: save.via } : {}), ...(save.deferred ? { deferred: true } : {}),
    ...(save.savedAt ? { savedAt: save.savedAt } : {}),
  }
}
const fromSettled = (settled: Settled): Omit<AnswerRead, 'id' | 'state'> => ({
  choice: String(settled.decision), label: String(settled.label ?? ''),
  ...(typeof settled.steer === 'string' && settled.steer ? { steer: settled.steer } : {}),
  ...(typeof settled.via === 'string' && settled.via ? { via: settled.via } : {}),
  ...(typeof settled.saved_at === 'string' ? { savedAt: settled.saved_at } : {}),
})

/**
 * Pure: one id's answer from its latest save, its row, its settled `resolved` entry and the original entry the record
 * kept. A bulk `logged` stamp never hides the decision under it, and between decisions the newest holds
 * (blank/holds.ts). Two that disagree with nothing to order them come back `unsettled`, with both.
 */
export function answerFrom(id: string, save: Save | null, row: RowDoc | null, settled: Settled | null, original: Settled | null = null): AnswerRead {
  const read = new Map<Entry, Omit<AnswerRead, 'id' | 'state'>>()
  if (save && (answerOf(save) || (save.steer ?? '').trim() || save.deferred || save.status)) {
    const r = fromSave(save, row)
    read.set({ decision: r.choice || (save.deferred ? 'deferred' : 'steer'), saved_at: save.savedAt, steer: r.steer }, r)
  }
  for (const s of [settled, original]) if (s && typeof s.decision === 'string' && s.decision) read.set({ ...s }, fromSettled(s))
  const held = whichHolds([...read.keys()])
  if (held.state === 'holds') return { id, state: 'answered', ...read.get(held.entry)! }
  if (held.state === 'unsettled') return { id, state: 'unsettled', between: held.between.map((e) => read.get(e)!) }
  return { id, state: row ? 'open' : 'unknown id' }
}

/** The body of a `resolved` record, or null when the record is missing or does not parse. */
function entryIn(record: Record<string, unknown> | null): Settled | null {
  if (record?.kind !== 'resolved' || typeof record.body !== 'string') return null
  try { const e = JSON.parse(record.body); return e && typeof e === 'object' ? e as Settled : null } catch { return null }
}

const ANSWERED_KINDS = ['questions', 'positions', 'terms', 'causes'] as const

export async function readAnswers(ids: string[]): Promise<AnswerRead[]> {
  return Promise.all(ids.map(async (id) => {
    const row = await latestDoc('council', 'rows', id) as RowDoc | null
    const own = (row as { kind?: string } | null)?.kind
    // A row names its list. An id with no row is looked for in each, since the record outlives some cards.
    const kinds = ANSWERED_KINDS.filter((k) => !row || k === own)
    let last = answerFrom(id, null, row, null)
    for (const kind of kinds) {
      const [save, settled, original] = await Promise.all([
        latestDoc('council', kind, id), latestDoc('council', 'resolved', `${kind}--${id}`), latestDoc('council', 'records', `resolved-${kind}-${id}`),
      ])
      last = answerFrom(id, save as never, row, settled, entryIn(original))
      if (last.state === 'answered' || last.state === 'unsettled') return last
    }
    return last
  }))
}

interface Head {
  collection: string
  doc_id: string
  kind: string | null
  q: string | null
  name: string | null
  choice: string | null
  choices: unknown
  steer: string | null
  deferred: string | null
  supersedes?: unknown
  unfolded?: string | null
  look?: string | null
  rounds: unknown
  body: string | null
  decision: string | null
  saved_at: string | null
  received_at: Date
}

/** A read that failed. list_open reports it beside what it could still read, so a blank 500 never hides the pile. */
export interface ReadFail { read: string; detail: string }

/** Why a read failed, short enough to ride in a payload: the class and the first line of its message. */
export function why(e: unknown): string {
  const err = e as { name?: string; message?: string; code?: string; meta?: unknown } | null
  const name = typeof err?.name === 'string' ? err.name : 'Error'
  const code = typeof err?.code === 'string' && err.code ? ` [${err.code}]` : ''
  const raw = typeof err?.message === 'string' ? err.message : String(e)
  const msg = raw.split('\n').map((l) => l.trim()).filter(Boolean).join(' · ')
  const meta = err?.meta ? ' · ' + JSON.stringify(err.meta) : ''
  return `${name}${code}: ${msg || '(no message)'}${meta}`.slice(0, 500)
}

/** Postgres hands back a Date; a pooled proxy or replica may hand back text. Either is a moment. */
function iso(v: unknown): string {
  const d = v instanceof Date ? v : new Date(typeof v === 'string' || typeof v === 'number' ? v : '')
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}

import { rankByStakes, type StakesRead } from './stakes'

export interface OpenQuestion { id: string; q: string; kind: string; postedAt: string; link?: string; stakes?: StakesRead["stakes"]; defaultOnTimeout?: StakesRead["defaultOnTimeout"]; defaultWhy?: string }

/** A look row is flagged `look` or named -look-N, the same test post_rows uses. */
export const isLookHead = (id: string, look?: string | null) => look === 'true' || /-look-\d+$/.test(id)
export interface OpenTurn { battle: string; name: string; round: number; open: string[] }
export interface ReadyTicket { sourceKey: string; title: string; brief: string; owner: string; lanes: string[]; createdAt: string }

const BRIEF_CHARS = 600
const PER_LANE = 10

/** Pure: which rows are open questions and which battles have an open turn, from the latest head of each document. */
export function openFrom(heads: Head[], limit: number) {
  const saved = new Map<string, Head>()
  const rows = new Map<string, Head>()
  for (const h of heads) if (h.collection === 'questions') saved.set(h.doc_id, h)
    else if (h.collection === 'rows') rows.set(h.doc_id, h)
  // A row the record settled (a `resolved` doc, or a `records` file named resolved/questions/<id>) is not open either,
  // the page leaves it off Open; a deferred one comes back, so it stays.
  const settled = new Set<string>()
  for (const h of heads) {
    if (h.collection === 'resolved' && h.doc_id.startsWith('questions--') && h.decision !== 'deferred') settled.add(h.doc_id.slice('questions--'.length))
    if (h.collection === 'records' && h.kind === 'resolved' && h.name?.startsWith('questions/')) {
      let deferred = false
      try { deferred = JSON.parse(h.body ?? '{}').decision === 'deferred' } catch { /* settled */ }
      if (!deferred) settled.add(h.name.slice('questions/'.length))
    }
  }
  const answered = (id: string) => {
    if (settled.has(id)) return true
    const s = saved.get(id)
    if (!s) return false
    const many = Array.isArray(s.choices) ? s.choices.filter(Boolean) : []
    return !!(s.choice || many.length || (s.steer ?? '').trim() || s.deferred === 'true')
  }
  // A card a newer card names in `supersedes` is folded under it and asks nothing, so the pile list leaves it out too and
  // says where it went (`folded`). An answered replacement folds it just the same: his answer there is the answer.
  const foldedInto = replacedBy([...rows.values()].filter((h) => h.kind === 'questions' || h.kind === 'positions')
    .map((h) => ({ id: h.doc_id, supersedes: h.supersedes })))
  const questions: OpenQuestion[] = []
  const folded: { id: string; into: string }[] = []
  for (const h of rows.values()) {
    if (h.kind !== 'questions' || answered(h.doc_id)) continue
    const into = saved.get(h.doc_id)?.unfolded ? undefined : foldedInto.get(h.doc_id)
    if (into) { folded.push({ id: h.doc_id, into }); continue }
    questions.push({ id: h.doc_id, q: (typeof h.q === 'string' ? h.q : '').slice(0, 300), kind: h.kind, postedAt: iso(h.received_at),
      ...(isLookHead(h.doc_id, h.look) ? { link: lookUrl(h.doc_id) } : {}) })
  }
  questions.sort((a, b) => b.postedAt.localeCompare(a.postedAt))
  const turns: OpenTurn[] = []
  for (const h of heads) {
    if (!Array.isArray(h.rounds) || !(h.kind === 'battles' || h.collection === 'battles')) continue
    for (const r of h.rounds as { n?: number; questions?: unknown }[]) {
      const open = (Array.isArray(r.questions) ? r.questions : []).filter((q): q is string => typeof q === 'string' && !answered(q))
      if (open.length) { turns.push({ battle: h.doc_id, name: h.name ?? h.doc_id, round: r.n ?? 0, open }); break }
    }
  }
  return { totalQuestions: questions.length, questions: questions.slice(0, limit), ...(folded.length ? { folded } : {}), battleTurns: turns.slice(0, limit) }
}

/** Pure: the part of an open list that names only rows the reader may see. */
export function openWithin(open: ReturnType<typeof openFrom>, mine: Set<string>, limit: number): ReturnType<typeof openFrom> {
  const questions = open.questions.filter((q) => mine.has(q.id))
  const folded = (open.folded ?? []).filter((f) => mine.has(f.id) && mine.has(f.into))
  const battleTurns = open.battleTurns.filter((t) => mine.has(t.battle))
    .map((t) => ({ ...t, open: t.open.filter((q) => mine.has(q)) })).filter((t) => t.open.length)
  return { totalQuestions: questions.length, questions: questions.slice(0, limit), ...(folded.length ? { folded } : {}), battleTurns: battleTurns.slice(0, limit) }
}

/** `scope` is an invited member's: tickets, questions and battle turns are then those of their own campaigns. */
export async function listOpen(limit: number, scope?: CouncilMemberScope) {
  const failed: ReadFail[] = []
  // The rows and battles the page draws. Small per row, many rows.
  //
  // Two attempts, because a blank answer hides the pile. The wide read carries every row's choices and
  // rounds; if the pooler refuses it (a statement timeout, a payload past memory), the narrow read below
  // still names the open questions and battles, and `failed` says which shapes were dropped.
  const wide = async () => db.$queryRaw<Head[]>`
    SELECT DISTINCT ON (collection, doc_id) collection, doc_id,
      data->>'kind' AS kind, data->>'q' AS q, data->>'name' AS name,
      data->>'decision' AS decision,
      data->>'choice' AS choice, data->'choices' AS choices, data->>'steer' AS steer, data->>'deferred' AS deferred, data->'supersedes' AS supersedes, data->>'unfolded' AS unfolded, data->>'look' AS look,
      CASE WHEN data->>'kind' = 'battles' OR collection = 'battles' THEN data->'rounds' END AS rounds,
      data->>'savedAt' AS saved_at, received_at
    FROM board_saves
    WHERE board = 'council' AND collection IN ('rows', 'questions', 'battles', 'resolved')
    ORDER BY collection, doc_id, received_at DESC, id DESC`
  const narrow = async () => db.$queryRaw<Head[]>`
    SELECT DISTINCT ON (collection, doc_id) collection, doc_id,
      data->>'kind' AS kind, data->>'q' AS q, data->>'name' AS name,
      data->>'decision' AS decision,
      data->>'choice' AS choice, data->>'steer' AS steer, data->>'deferred' AS deferred, data->'supersedes' AS supersedes, data->>'unfolded' AS unfolded, data->>'look' AS look,
      data->>'savedAt' AS saved_at, received_at
    FROM board_saves
    WHERE board = 'council' AND collection IN ('rows', 'questions', 'battles', 'resolved')
    ORDER BY collection, doc_id, received_at DESC, id DESC`
  let heads: Head[] = []
  const first = await wide().catch((e: unknown) => { failed.push({ read: 'board_saves', detail: why(e) }); return null })
  if (first) heads = first
  else {
    const second = await narrow().catch((e: unknown) => { failed.push({ read: 'board_saves_narrow', detail: why(e) }); return null })
    if (second) {
      heads = second
      failed.push({ read: 'board_saves_narrow', detail: 'the wide read failed, so questions and battles list without their choices and rounds' })
    }
  }
  // The records that settle a question, and only those. The wide read above used to drag every
  // record body along with it (the whole pass corpus); that is what timed out and hid the pile.
  const settledRecords = await db.$queryRaw<Head[]>`
    SELECT DISTINCT ON (doc_id) 'records' AS collection, doc_id,
      data->>'kind' AS kind, data->>'name' AS name, data->>'body' AS body,
      data->>'savedAt' AS saved_at, received_at
    FROM board_saves
    WHERE board = 'council' AND collection = 'records'
      AND data->>'kind' = 'resolved' AND data->>'name' LIKE 'questions/%'
    ORDER BY doc_id, received_at DESC, id DESC`.catch((e: unknown) => {
    failed.push({ read: 'board_records', detail: why(e) })
    return [] as Head[]
  })
  // Only what this read asked for: a settled question's record. openFrom applies the same test, so a
  // row that arrived from anywhere else is dropped rather than counted twice.
  heads.push(...settledRecords.filter((h) =>
    h.collection === 'records' && h.kind === 'resolved' && (h.name ?? '').startsWith('questions/')))
  // Every ready ticket, walked in pages and kept only as counts and the first few per lane: one read of every ready
  // ticket's whole basis grows past 5 MB (2026-12-30). The basis is read only for a member, whose scope needs it.
  type ReadyRow = { id: string; createdAt: Date; sourceKey: string; title: string; brief: string | null; lane: string; lanes: string[] | null; basis?: unknown }
  const lanes: Record<string, { count: number; tickets: ReadyTicket[] }> = {}
  try {
    for await (const page of ticketPages<ReadyRow>(db, { page: scope ? 32 : 500,
      where: Prisma.sql`lane <> 'box-execution' AND state = 'ready'`,
      fields: scope ? Prisma.sql`source_key AS "sourceKey", title, left(brief, ${Prisma.raw(String(BRIEF_CHARS + 1))}) AS brief, lane, lanes, basis`
        : Prisma.sql`source_key AS "sourceKey", title, left(brief, ${Prisma.raw(String(BRIEF_CHARS + 1))}) AS brief, lane, lanes` })) {
      for (const t of scope ? page.filter((t) => memberCanReadTicket(scope, { lane: t.lane, lanes: t.lanes, basis: t.basis })) : page) {
        const l = (lanes[t.lane] ??= { count: 0, tickets: [] })
        l.count++
        if (l.tickets.length < PER_LANE) {
          l.tickets.push({
            sourceKey: t.sourceKey, title: String(t.title ?? ''),
            brief: (t.brief ?? '').length > BRIEF_CHARS ? (t.brief ?? '').slice(0, BRIEF_CHARS) + '…' : (t.brief ?? ''),
            owner: t.lane, lanes: Array.isArray(t.lanes) ? t.lanes : [], createdAt: iso(t.createdAt),
          })
        }
      }
    }
  } catch (e: unknown) { failed.push({ read: 'work_tickets', detail: why(e) }) }
  let open: ReturnType<typeof openFrom> = { totalQuestions: 0, questions: [], battleTurns: [] }
  if (heads.length || settledRecords.length) {
    try {
      open = scope
        ? openWithin(openFrom(heads, Infinity), new Set((await memberRows(scope.campaigns)).keys()), limit)
        : openFrom(heads, limit)
    } catch (e) { failed.push({ read: 'open_from', detail: why(e) }) }
  }
  // Stakes: what each open row blocks (graph edges) and what silence does to it. A failed edge read leaves the order as is.
  if (open.questions.length) {
    const edges = await Promise.resolve().then(() => db.boardEdge.findMany({
      where: { board: 'council', kind: 'blocks', retiredAt: null, fromNode: { in: open.questions.map((q) => `row:${q.id}`) } },
      select: { fromNode: true, toNode: true }, take: 5000,
    })).catch((e: unknown) => { failed.push({ read: 'board_edges', detail: why(e) }); return [] as { fromNode: string; toNode: string }[] })
    open = { ...open, questions: rankByStakes(open.questions, edges) as unknown as typeof open.questions }
  }
  return { board: 'council', asOf: new Date().toISOString(), ...open, readyTickets: lanes, ...(failed.length ? { failed } : {}) }
}

export interface VisibleRead {
  id: string
  visible: boolean
  where: string
  why: string
}

/**
 * Pure: for each id, whether the page will draw it and where, from the data the page's script would carry. It runs the
 * same `merge` as /board/data.js, then the page's own status rule (`status` and `qLook` in board/template.html): a save
 * later than the record is `saved`, a record alone is `recorded`, neither is `open`; a look sits on Your eyes, a card
 * inside a battle sits in the battle, and a question a newer card supersedes asks nothing, answered or not, unless he
 * brought it back.
 */
export function visibleFrom(docs: Parameters<typeof merge>[0], ids: string[]): VisibleRead[] {
  const out = merge(docs)
  const resolved = (out.resolved ?? {}) as Resolved
  const inBattle = new Set<string>()
  for (const b of (out.battles as Record<string, unknown>[] | undefined) ?? [])
    for (const r of (b.rounds as Record<string, unknown>[] | undefined) ?? [])
      for (const id of [...((r.questions as string[]) ?? []), ...((r.positions as string[]) ?? [])]) inBattle.add(id)
  const cards = (kind: string) => (out[kind] as Record<string, unknown>[] | undefined) ?? []
  const statusOf = (kind: string, c: Record<string, unknown>) => {
    const r = resolved[kind]?.[String(c.id)]
    if (typeof c.savedAt === 'string' && (!r || Date.parse(c.savedAt) > recordedAt(r))) return 'saved'
    return r ? 'recorded' : 'open'
  }
  const replaced = replacedBy(Object.entries(docs.rows ?? {}).filter(([, r]) => r.kind === 'questions' || r.kind === 'positions')
    .map(([id, r]) => ({ id, supersedes: r.supersedes })))
  return ids.map((id): VisibleRead => {
    const raw = docs.rows?.[id] ?? docs.battles?.[id] // the record's own battles draw too (#971)
    if (!raw) return { id, visible: false, where: 'nowhere', why: 'No row with this id in the store, so the page has nothing to draw.' }
    const kind = typeof raw.kind === 'string' ? raw.kind : ''
    if (!(LISTS as readonly string[]).includes(kind))
      return { id, visible: false, where: 'nowhere', why: `The row's kind is "${kind}", and the page draws only ${LISTS.join(', ')}.` }
    const card = cards(kind).find((c) => c.id === id)
    const top = replaced.get(id)
    const foldWhy = `${top} replaced it, so it folds under that card and asks nothing.`
    if (!card && top && kind === 'questions' && !docs.questions?.[id]?.savedAt && !docs.resolved?.[`questions--${id}`])
      return { id, visible: false, where: 'nowhere', why: foldWhy }
    if (!card) return { id, visible: false, where: 'nowhere', why: 'The record settled it, so /board/data.js leaves it out; it stays in the store.' }
    const st = statusOf(kind, card)
    if (st === 'saved') return { id, visible: false, where: 'Answered', why: `He answered it (saved ${String(card.savedAt)}), so it left Open. It is not missing.` }
    if (st === 'recorded') return { id, visible: false, where: 'Settled', why: 'The record holds a decision for it, so it is off Open.' }
    if (inBattle.has(id)) return { id, visible: true, where: 'a battle card', why: 'A battle names it, so it draws inside the battle, not on Open.' }
    if (kind === 'questions' && top && !card.unfolded) return { id, visible: false, where: 'nowhere', why: foldWhy }
    if (kind === 'questions' && card.look === true) return { id, visible: true, where: 'Your eyes', why: 'Open look; the page draws it on Your eyes.' }
    return { id, visible: true, where: 'Open', why: 'Open and not in a battle; the page draws it on Open.' }
  })
}

/** `campaigns` is an invited member's: a row outside them reads as one that was never posted. */
export async function checkVisible(ids: string[], campaigns?: string[]): Promise<VisibleRead[]> {
  if (!campaigns) return visibleFrom(await latestDocs('council'), ids)
  const mine = await memberRowsOf(ids, campaigns)
  const seen = mine.size ? visibleFrom(await latestDocs('council'), [...mine.keys()]) : []
  return ids.map((id) => seen.find((r) => r.id === id) ?? { id, visible: false, where: 'nowhere', why: 'No row by that id in your campaigns.' })
}
