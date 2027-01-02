/**
 * amend_ticket: repair the contract of a ticket that is already filed (Wendell, chat ruling; council execution contract
 * amendment, ticket cmxg4r5uo00vt2oehred2jn4y).
 * @description A ticket filed without repo, files, done or goal (see contract.ts) stays out of the lanes with no
 * project memory, and before this move the only fix was to file a second ticket, which loses the ticket id, his ruling
 * and the history. An amendment writes the four contract fields into `basis.contract` and nothing else: the id, the
 * source key, title, brief, state, lane, `basis.ruling`, `basis.answer`, `basis.source`, `basis.at`, `basis.by`,
 * `basis.rows` and every earlier note stay as they were. Each change that lands adds one entry to `basis.amendments`
 * (who, when, why, and each field's old and new value), so the audit trail is on the ticket.
 *
 * Corrections: `title` and `brief` can be replaced, because a wrong brief is the first thing a worker reads. They live on
 * the ticket row, so they are written there, in the same guarded update as the basis, and the entry keeps the whole old
 * and new text. Changing either needs `authority`: the person's words and where they said them, kept on the entry. It is
 * the caller's attestation; the server cannot verify it. `correctionsOf` lists the entries newest first for read_ticket.
 *
 * Alignment (ticket cmxmh95f600mz1lobqt9q9mmy): `parent` and `campaign` are written to the basis as typed nodes, so the
 * graph links them and the next claim reads them. A goal must resolve in lens_goals (alignment-gate.ts). Binding a parent
 * or campaign, or replacing a goal that still resolves, needs `authority`: the person's words and where they said them,
 * kept on the audit entry. It is the caller's attestation, as post_ticket's ruling is; the server cannot verify it.
 *
 * Refusals (status, nothing written): unknown ticket or the execution lane (404); a claimed, done or failed ticket
 * (409: a crew holds it, or it is closed); an empty amendment, an unknown field, a repo that is not owner/name, a files
 * list that is empty or holds an absolute path or `..`, a blank done or goal, a title that is blank, over 200 characters
 * or more than one line, or a brief that is blank or over 20000 characters (400); a title or brief change, an alignment
 * change, or a replacement of a resolving goal with no authority (403); a goal, parent or campaign that does not
 * resolve, or an ancestor that sits under this ticket (422).
 * Idempotent: an amendment that leaves the contract as it is writes nothing and answers `changed: false`.
 * Every answer reads the ticket back from the store, so the caller sees what is stored, not what it sent.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'
import { cleanContract, contractFromBrief, contractGaps, contractLine, contractOf, type TicketContract } from './contract'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { goalOwners, loadContext, type ContextSnapshot } from '@/lib/board/context-reconcile-db'
import { checkAncestor, checkGoal, goalOptions, goalRefusal, type GoalRemedy } from './alignment-gate'

type Db = PrismaClient | Prisma.TransactionClient

export const AMENDABLE = ['repo', 'files', 'done', 'goal', 'parent', 'campaign', 'title', 'brief'] as const
const CONTRACT_FIELDS = ['repo', 'files', 'done', 'goal'] as const
const ANCESTORS = ['parent', 'campaign'] as const
const TEXT_FIELDS = ['title', 'brief'] as const
// The limits post_ticket clips to (chat-ticket.ts). Here a longer text is refused, so a correction is never cut short.
const TEXT_MAX = { title: 200, brief: 20000 } as const
type AmendField = (typeof AMENDABLE)[number]
type AmendSet = TicketContract & { parent?: string; campaign?: string; title?: string; brief?: string }
/** The person's words that allow an alignment, title or brief change, and where they said them. */
export interface Authority { ruling: string; source: string }
export interface AmendOptions { authority?: unknown; postedAs?: string; owners?: string[] }
export const AMENDABLE_STATES = ['ready', 'held'] as const
const REPO = /^[\w.-]+\/[\w.-]+$/
const MAX_AMENDMENTS = 50

export interface AmendmentEntry {
  at: string; by: string; postedAs?: string; reason?: string; authority?: Authority
  changed: Partial<Record<AmendField, { from: unknown; to: unknown }>>
}

type Refusal = { ok: false; status: number; error: string; remedy?: GoalRemedy }
const no = (status: number, error: string): Refusal => ({ ok: false, status, error })
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Check loose input and return the fields to set, or the reason it is refused. Nothing is silently dropped. */
export function validateAmendment(a: unknown): { ok: true; set: AmendSet } | Refusal {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return no(400, 'amend_ticket needs an amendment with at least one of repo, files, done, goal, parent, campaign, title, brief')
  const o = a as Record<string, unknown>
  const unknown = Object.keys(o).filter(k => !(AMENDABLE as readonly string[]).includes(k) && o[k] !== undefined)
  if (unknown.length) return no(400, `Only ${AMENDABLE.join(', ')} can be amended; not ${unknown.join(', ')}. His ruling and the rows are never changed here; title and brief need authority.`)
  const set: AmendSet = {}
  if (o.repo !== undefined) {
    const repo = typeof o.repo === 'string' ? o.repo.trim() : ''
    if (!REPO.test(repo)) return no(400, 'repo must be owner/name, for example johnair01/bars-engine')
    set.repo = repo
  }
  if (o.files !== undefined) {
    const raw = Array.isArray(o.files) ? o.files : typeof o.files === 'string' ? o.files.split(',') : null
    if (!raw || raw.some(f => typeof f !== 'string')) return no(400, 'files must be a list of paths')
    const files = [...new Set((raw as string[]).map(f => f.trim()).filter(Boolean))]
    if (!files.length) return no(400, 'files must name at least one path')
    if (files.length > 50) return no(400, 'files may name at most 50 paths')
    const badPath = files.find(f => f.length > 300 || f.startsWith('/') || f.split('/').includes('..'))
    if (badPath) return no(400, `files must be repo-relative paths with no leading slash and no "..": ${badPath.slice(0, 80)}`)
    set.files = files
  }
  for (const k of ['done', 'goal', 'parent', 'campaign'] as const) {
    if (o[k] === undefined) continue
    const v = typeof o[k] === 'string' ? (o[k] as string).trim() : ''
    if (!v) return no(400, `${k} must be non-empty text`)
    set[k] = v.slice(0, k === 'done' ? 1000 : k === 'goal' ? 120 : 300)
  }
  for (const k of TEXT_FIELDS) {
    if (o[k] === undefined) continue
    const v = typeof o[k] === 'string' ? (o[k] as string).trim() : ''
    if (!v || v.length > TEXT_MAX[k]) return no(400, `${k} must be 1 to ${TEXT_MAX[k]} characters`)
    if (k === 'title' && /[\r\n]/.test(v)) return no(400, 'title must be one line')
    set[k] = v
  }
  if (!Object.keys(set).length) return no(400, 'amend_ticket needs an amendment with at least one of repo, files, done, goal, parent, campaign, title, brief')
  return { ok: true, set }
}

function authorityOf(a: unknown): Authority | null {
  const o = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>
  const ruling = typeof o.ruling === 'string' ? o.ruling.trim().slice(0, 4000) : '', source = typeof o.source === 'string' ? o.source.trim().slice(0, 300) : ''
  return ruling && source ? { ruling, source } : null
}

/** What was corrected on a ticket, newest first, for a reader to meet before the brief. Empty when nothing was. */
export function correctionsOf(basis: unknown) {
  const a = (basis as { amendments?: unknown } | null)?.amendments
  return (Array.isArray(a) ? (a as AmendmentEntry[]) : []).filter(e => e && typeof e === 'object')
    .map(e => ({ at: e.at, by: e.by, reason: e.reason ?? null, authority: e.authority ?? null, fields: Object.keys(e.changed ?? {}) })).reverse()
}

export async function amendTicket(db: Db, id: string, amendment: unknown, by: string, reason = '', now = new Date(), opts: AmendOptions = {}) {
  const v = validateAmendment(amendment)
  if (!v.ok) return v
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t || t.lane === EXECUTION_LANE) return no(404, 'No such ticket')
  if (!(AMENDABLE_STATES as readonly string[]).includes(t.state))
    return no(409, `The ticket is ${t.state}; only a ready or held ticket can be amended. A claimed ticket is its crew's, and a closed one is a record.`
      + (t.state === 'claimed' ? ` To tell whoever holds it something, post_board_docs a record (collection records) with kind research, title, body, path council/notes/<its id>.md, provenance.author and links [{"to": "ticket:${id}", "kind": "asks"}]; the board hands it to them, and the ticket cannot publish or finish until they answer it.` : ''))

  const basis = (t.basis && typeof t.basis === 'object' && !Array.isArray(t.basis) ? t.basis : {}) as Record<string, unknown>
  // What the ticket holds now: its stored contract, filled from the brief's lines where the basis is silent.
  const current = contractOf(basis, t.brief)
  const stored = cleanContract(basis.contract)
  const changed: AmendmentEntry['changed'] = {}
  for (const k of CONTRACT_FIELDS) {
    if (v.set[k] === undefined) continue
    if (!same(current[k], v.set[k])) changed[k] = { from: current[k] ?? null, to: v.set[k] }
  }
  const text: { title?: string; brief?: string } = {}
  for (const k of TEXT_FIELDS) {
    if (v.set[k] === undefined || v.set[k] === t[k]) continue
    text[k] = v.set[k]
    changed[k] = { from: t[k], to: v.set[k] }
  }
  if (text.brief !== undefined) {
    // A contract field the store does not hold is read from the brief's lines, so a new brief can move it. Log that too.
    const read = contractFromBrief(text.brief) as Record<string, unknown>
    for (const k of CONTRACT_FIELDS) {
      if (v.set[k] !== undefined || stored[k] !== undefined || same(current[k], read[k])) continue
      changed[k] = { from: current[k] ?? null, to: read[k] ?? null }
    }
  }
  const owners = opts.owners ?? goalOwners()
  const authority = authorityOf(opts.authority)
  const textNeeds = text.title !== undefined || text.brief !== undefined
  if (textNeeds && !authority) return no(403, 'changing the title or brief needs authority: { ruling, source }, the person\'s words quoted exactly and where they said them. Nothing was written.')
  let needs: string | null = null
  if (changed.goal) {
    const next = await checkGoal(db, v.set.goal!, owners)
    if (next.status !== 'resolved') {
      const remedy = await goalOptions(db, `${t.title} ${t.brief} ${current.done ?? ''}`, owners)
      return { ...no(422, goalRefusal(next, remedy)), remedy }
    }
    const held = current.goal ? await checkGoal(db, current.goal, owners) : null
    // The same goal under its other id is a respelling, not a replacement.
    if (held?.status === 'resolved' && held.goal !== next.goal) needs = `replacing goal ${current.goal}, which still resolves,`
  }
  const bind: Partial<Record<(typeof ANCESTORS)[number], string>> = {}
  for (const k of ANCESTORS) {
    if (v.set[k] === undefined) continue
    const a = await checkAncestor(db, id, k, v.set[k]!)
    if (!a.ok) return no(422, a.error)
    if (same(basis[k], a.node)) continue
    bind[k] = a.node
    changed[k] = { from: basis[k] ?? null, to: a.node }
    needs ??= `binding a ${k}`
  }
  if (needs && !authority) return no(403, `${needs} needs authority: { ruling, source }, the person's words quoted exactly and where they said them. Nothing was written.`)
  const keys = Object.keys(changed) as AmendField[]
  let wrote = false
  if (keys.length) {
    const contract: TicketContract = { ...stored }
    for (const k of CONTRACT_FIELDS) if (changed[k] && v.set[k] !== undefined) (contract as Record<string, unknown>)[k] = v.set[k]
    const history = Array.isArray(basis.amendments) ? (basis.amendments as AmendmentEntry[]) : []
    const entry: AmendmentEntry = { at: now.toISOString(), by: by.slice(0, 120) || 'unknown', ...(opts.postedAs ? { postedAs: opts.postedAs } : {}), ...((needs || textNeeds) && authority ? { authority } : {}), ...(reason ? { reason: reason.slice(0, 1000) } : {}), changed }
    // A breakdown made before bounce.ts had its own key sits under `campaign`; it moves aside rather than being lost.
    const broken = bind.campaign && basis.campaign && typeof basis.campaign === 'object' ? { breakdown: basis.campaign } : {}
    const next = { ...basis, ...broken, ...bind, contract, amendments: [...history, entry].slice(-MAX_AMENDMENTS) }
    // Guarded in the write itself by the state and the version read above, so neither a claim nor another amendment that
    // lands in between is overwritten, and the authority check holds for the goal that is actually replaced.
    const r = await db.workTicket.updateMany({ where: { id, state: { in: [...AMENDABLE_STATES] }, updatedAt: t.updatedAt }, data: { ...text, basis: next as object } })
    if (!r.count) return no(409, 'The ticket changed while it was being amended; read it again and retry.')
    wrote = true
  }
  const back = await db.workTicket.findUnique({ where: { id } })
  if (!back) return no(404, 'No such ticket')
  // A goal sent again unchanged still rewrites the edges, which retires a stale `serves` link left from before.
  if (wrote || v.set.goal !== undefined) await writeTicketEdges(db, back)
  const contract = contractOf(back.basis, back.brief)
  const amendments = ((back.basis as Record<string, unknown> | null)?.amendments ?? []) as AmendmentEntry[]
  // What a claim would read now, from the store. The write has landed, so a failed read is named and never thrown.
  let alignment: Pick<ContextSnapshot, 'collective' | 'personal'> | null = null
  if (keys.some(k => k === 'goal' || k === 'parent' || k === 'campaign')) {
    try { const { collective, personal } = await loadContext(db, back, { asOf: now.toISOString(), owners }); alignment = { collective, personal } } catch { /* the amendment stands */ }
  }
  return { ok: true as const, changed: wrote, alignment, fields: keys, ticket: back, contract, lacks: contractGaps(contract), line: contractLine(contract), amendments }
}
