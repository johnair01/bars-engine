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
import { goalOwners } from '@/lib/board/context-reconcile-db'
import { checkGoal, goalOptions, goalRefusal, type GoalRemedy } from './alignment-gate'
import { conceptBrief, IMAGE_LANES, needsImage, NEEDS_IMAGE } from './concept-art'
import { ADMISSION_PENDING, admissionPending } from './admission-hold'

type Db = PrismaClient | Prisma.TransactionClient
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function postChatTicket(db: Db, a: Record<string, unknown>, owners = goalOwners()):
  Promise<{ ok: true; id: string; lane: string; state: string; admission?: { status: typeof ADMISSION_PENDING; remedy: GoalRemedy }; build?: { id: string; lane: string; state: string } } | { ok: false; error: string; remedy?: GoalRemedy }> {
  const title = clip(a.title, 200), brief = clip(a.brief, 20000), ruling = clip(a.ruling, 4000)
  const source = clip(a.source, 300), by = clip(a.by, 120), postedAs = clip(a.postedAs, 200)
  if (!title) return { ok: false, error: 'post_ticket needs title' }
  if (!brief) return { ok: false, error: 'post_ticket needs brief: what the worker does, written as a `then` line is' }
  // Work a worker found while on another ticket needs no words of his: it names that ticket in `from` and takes its
  // goal. Anything wider than that goal is a question for him, not a ticket.
  const from = ruling ? '' : clip(a.from, 80).replace(/^ticket:/, '')
  if (!ruling && !from) return { ok: false, error: 'post_ticket needs ruling (his words, quoted exactly) or from (the ticket whose work turned this up). A ticket with neither is refused.' }
  if (!ruling) return postFound(db, a, { title, brief, from, by, postedAs })
  if (!source) return { ok: false, error: 'post_ticket needs source: the thread or chat and the message id where he said it' }
  const lanes = parseExplicitLanes(a.lanes)
  if (!lanes.ok) return { ok: false, error: lanes.error }
  // `needs: ['image']` says the work is a drawing; `build` is the Claude build that follows it. A ticket that needs an
  // image model goes to an image lane whatever lane was named (queue.pushTicket); with `build` it becomes two tickets.
  const needsArg = Array.isArray(a.needs) ? a.needs.filter((x): x is string => typeof x === 'string') : undefined
  const build = clip(a.build, 20000)
  const wantsImage = !!build || needsImage(title, brief, needsArg ? { needs: needsArg } : null)
  if (build && needsArg && !needsArg.includes(NEEDS_IMAGE)) return { ok: false, error: 'build follows concept art, so needs must name image (or be left out)' }
  if (lanes.explicit && !wantsImage) {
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
  const digest = createHash('sha256').update([ruling, source, title].join('\n')).digest('hex').slice(0, 24)
  const common = { rows: [], answer: ruling, label: 'chat ruling', steer: '', savedAt: at,
    basis: 'chat', ruling, source, at, ...(by ? { by } : {}), ...(postedAs ? { postedAs } : {}), ...(Object.keys(contract).length ? { contract } : {}) }
  // A goal is admitted only when it resolves the way a claim will resolve it. A genuine no-fit retains the exact
  // intent as one held ticket so the ordinary move ledger can work its admission, without giving a worker a claim.
  const goal = await checkGoal(db, contract.goal ?? '', owners)
  if (goal.status !== 'resolved') {
    const remedy = await goalOptions(db, `${title} ${brief} ${contract.done ?? ''}`, owners)
    // Opt in until an authenticated same-ticket release path exists. Default refusal stays safe and unchanged.
    if (a.admissionRecovery === true && !contract.goal && owners.length && !remedy.suggested && !build) {
      const intentDigest = createHash('sha256').update(JSON.stringify([ruling, source, title, brief, contract])).digest('hex')
      const r = await pushTicket(db, { sourceKey: `chat/${digest}`, title, brief,
        basis: { ...common, ...(needsArg ? { needs: needsArg } : {}), ...inherit,
          admission: { status: ADMISSION_PENDING, intentDigest, refusal: goalRefusal(goal, remedy),
            ...(clip(a.campaign, 200) ? { candidateCampaign: clip(a.campaign, 200) } : {}), at } } as never,
        lanes: lanes.lanes, explicitLanes: lanes.explicit, state: 'held' })
      const prior = (r.ticket.basis as { admission?: { intentDigest?: string } } | null)?.admission
      if (!r.created && (!admissionPending(r.ticket.basis) || prior?.intentDigest !== intentDigest))
        return { ok: false, error: `duplicate: this ruling, source and title already made ticket ${r.ticket.id}` }
      return { ok: true, id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state,
        admission: { status: ADMISSION_PENDING, remedy } }
    }
    return { ok: false, error: `post_ticket needs goal, a LensGoal the ticket serves: ${goalRefusal(goal, remedy)}`, remedy }
  }
  if (build) {
    // The pair: the concept ticket (image lane) first, then the build held behind it. Both share the ruling and source.
    const gate = a.gate === 'auto' ? 'auto' : 'look'
    const c = await pushTicket(db, { sourceKey: `chat/${digest}`, title, brief: conceptBrief(title, build, 'the build ticket'),
      basis: { ...common, ...inherit, needs: [NEEDS_IMAGE] } as never, lanes: [IMAGE_LANES[0]] as never, explicitLanes: true })
    if (!c.created) return { ok: false, error: `duplicate: this ruling, source and title already made ticket ${c.ticket.id}` }
    const b = await pushTicket(db, { sourceKey: `chat/${digest}-build`, title: `Build after concept art: ${title}`.slice(0, 200), brief: build,
      basis: { ...common, needs: [], conceptRequired: true, blockedOn: [c.ticket.id], gate } as never,
      lanes: lanes.lanes, explicitLanes: lanes.explicit, state: 'held' })
    await db.workTicket.update({ where: { id: c.ticket.id }, data: { basis: { ...((c.ticket.basis ?? {}) as object), unblocks: [b.ticket.id] } as Prisma.InputJsonValue } })
    return { ok: true, id: c.ticket.id, lane: c.ticket.lane, state: c.ticket.state, build: { id: b.ticket.id, lane: b.ticket.lane, state: b.ticket.state } }
  }
  const r = await pushTicket(db, {
    sourceKey: `chat/${digest}`, title, brief,
    basis: { ...common, ...(needsArg ? { needs: needsArg } : {}), ...inherit } as never,
    lanes: lanes.lanes, explicitLanes: lanes.explicit,
  })
  if (!r.created) return { ok: false, error: `duplicate: this ruling, source and title already made ticket ${r.ticket.id}` }
  return { ok: true, id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state }
}

/**
 * A ticket filed from another ticket. It takes that ticket's goal and repo, goes to the claude lane only (the Box starts
 * other lanes unattended, so a found ticket never starts itself), and carries no ruling, so nothing reads it as his yes.
 */
async function postFound(db: Db, a: Record<string, unknown>, t: { title: string; brief: string; from: string; by: string; postedAs: string }):
  Promise<{ ok: true; id: string; lane: string; state: string } | { ok: false; error: string }> {
  if (!t.by) return { ok: false, error: 'a found ticket needs by: the session filing it' }
  if (a.lanes !== undefined || a.build !== undefined || a.gate !== undefined || a.manifest !== undefined || a.artifactType !== undefined)
    return { ok: false, error: 'a found ticket takes no lanes, build, gate, manifest or artifactType; it goes to the claude lane' }
  const source = await db.workTicket.findUnique({ where: { id: t.from }, select: { id: true, basis: true } })
  if (!source) return { ok: false, error: `from: ticket ${t.from} is not in the store` }
  const kept = cleanContract((source.basis as { contract?: unknown } | null)?.contract)
  const asked = cleanContract({ repo: a.repo, files: a.files, done: a.done, goal: a.goal })
  if (!kept.goal) return { ok: false, error: `from: ticket ${t.from} serves no goal, so it cannot pass one on. Ask him on the board, or file with his ruling.` }
  if (asked.goal && asked.goal !== kept.goal) return { ok: false, error: `a found ticket keeps its source's goal (${kept.goal}). Work for another goal is a board question.` }
  if (asked.repo && kept.repo && asked.repo !== kept.repo) return { ok: false, error: `a found ticket keeps its source's repo (${kept.repo})` }
  if (!asked.done) return { ok: false, error: 'a found ticket needs done: one sentence a check can test' }
  const at = new Date().toISOString()
  const contract = { ...asked, goal: kept.goal, ...(kept.repo ? { repo: kept.repo } : {}) }
  const digest = createHash('sha256').update([t.from, t.title].join('\n')).digest('hex').slice(0, 24)
  const r = await pushTicket(db, {
    sourceKey: `found/${digest}`, title: t.title, brief: t.brief, lanes: ['claude'] as never, explicitLanes: true,
    basis: { rows: [], answer: '', label: 'found work', steer: '', savedAt: at, basis: 'found', from: t.from,
      source: `ticket:${t.from}`, at, by: t.by, ...(t.postedAs ? { postedAs: t.postedAs } : {}), contract } as never,
  })
  if (!r.created) return { ok: false, error: `duplicate: ticket ${t.from} already made ticket ${r.ticket.id} with this title` }
  return { ok: true, id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state }
}
