/**
 * post_ticket: a work ticket from a ruling Wendell gave in chat or a thread, not on a board row (brief
 * records/board-push-and-chat-tickets). It is the same WorkTicket an answered row writes, with basis.basis = 'chat' and the
 * ruling, source and time kept on it. A second ticket with the same ruling, source and title is refused.
 */
import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { kindBars, parseExplicitLanes, ticketKind } from './lanes'
import { pushTicket } from './queue'
import { validateManifest } from './manifest'
import { cleanContract } from './contract'

type Db = PrismaClient | Prisma.TransactionClient
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function postChatTicket(db: Db, a: Record<string, unknown>):
  Promise<{ ok: true; id: string; lane: string; state: string } | { ok: false; error: string }> {
  const title = clip(a.title, 200), brief = clip(a.brief, 20000), ruling = clip(a.ruling, 4000)
  const source = clip(a.source, 300), by = clip(a.by, 120), postedAs = clip(a.postedAs, 200)
  if (!title) return { ok: false, error: 'post_ticket needs title' }
  if (!brief) return { ok: false, error: 'post_ticket needs brief: what the worker does, written as a `then` line is' }
  if (!ruling) return { ok: false, error: 'post_ticket needs ruling: his words, quoted exactly. A ticket with no ruling is refused.' }
  if (!source) return { ok: false, error: 'post_ticket needs source: the thread or chat and the message id where he said it' }
  const lanes = parseExplicitLanes(a.lanes)
  if (!lanes.ok) return { ok: false, error: lanes.error }
  if (lanes.explicit) {
    const barred = kindBars(ticketKind(title, brief))
    if (barred.length && lanes.lanes.every(l => barred.includes(l)))
      return { ok: false, error: `This ticket reads as a picture or design ticket, which the ${lanes.lanes.join(', ')} lane does not take. Name claude, or omit lanes.` }
  }
  const at = clip(a.at, 40) || new Date().toISOString()
  if (Number.isNaN(Date.parse(at))) return { ok: false, error: 'at is not a time: use an ISO 8601 time' }
  // An inheritance manifest binds to the ticket here, at creation (a later attach is PATCH /api/work/tickets).
  let inherit: Record<string, unknown> = {}
  if (a.manifest !== undefined) {
    const m = validateManifest(a.manifest)
    if (!m.ok) return { ok: false, error: m.error }
    const undertaking = clip(a.undertaking, 200)
    inherit = { manifest: m.manifest, manifestDigest: m.digest, ...(undertaking ? { undertaking } : {}) }
  }
  const contract = cleanContract({ repo: a.repo, files: a.files, done: a.done, goal: a.goal })
  // An artifact type pins what its profile requires (inheritance-requirements.ts) beside any manifest: the gate then holds
  // chatgpt_complete and close_ticket to it. Loaded only when asked, so a plain ticket touches no store.
  if (a.artifactType !== undefined) {
    const { pinForTicket } = await import('./inheritance-boundary')
    const p = await pinForTicket({ ...a, goal: a.goal })
    if (!p.ok) return { ok: false, error: p.error }
    // With no manifest of its own, the pin is the manifest, so the box dispatcher (scripts/box/inherit_dispatch.py)
    // delivers the exact pinned bytes and proves retrieval by its nonce challenge (body-utf8-v1 is its PROFILE_BODY).
    if (p.inheritance) inherit = { ...(inherit.manifest ? inherit : { manifest: p.inheritance.pin.manifest, manifestDigest: p.inheritance.pin.manifestDigest }), ...inherit, inheritance: p.inheritance }
  }
  if (!contract.goal) {
    const goals = await db.lensGoal.findMany({ where: { status: 'active' }, select: { stableKey: true }, orderBy: { stableKey: 'asc' }, take: 24 })
    const ids = goals.map(g => g.stableKey).join(', ')
    return { ok: false, error: `post_ticket needs goal: a LensGoal id the ticket serves${ids ? ` (${ids})` : ''}; run python3 council/goal_pass.py cascade for the tree.` }
  }
  const digest = createHash('sha256').update([ruling, source, title].join('\n')).digest('hex').slice(0, 24)
  const r = await pushTicket(db, {
    sourceKey: `chat/${digest}`, title, brief,
    basis: { rows: [], answer: ruling, label: 'chat ruling', steer: '', savedAt: at,
      basis: 'chat', ruling, source, at, ...(by ? { by } : {}), ...(postedAs ? { postedAs } : {}), ...(Object.keys(contract).length ? { contract } : {}), ...inherit } as never,
    lanes: lanes.lanes, explicitLanes: lanes.explicit,
  })
  if (!r.created) return { ok: false, error: `duplicate: this ruling, source and title already made ticket ${r.ticket.id}` }
  return { ok: true, id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state }
}
