import { parseLeftovers, withLeftovers } from '@/lib/work/leftovers'
import { closeTicket } from '@/lib/work/queue'
import { postChatTicket } from '@/lib/work/chat-ticket'
import { authorStamp } from '@/lib/board/author'
import { readOntologyRecord } from '@/lib/board/ontology-records'
import { MAX_CONTENT_FILES, putContent } from '@/lib/board/put-content'
import { findDocs, latestDoc } from '@/lib/board/store'
import { liveBuiltBy, liveUnderTicket } from '@/lib/board/edges'
import { writeEdges } from '@/lib/board/edges-db'
import {
  isKitText, isText, kitPathError, livePathError, liveUrl, putKitFile, putLiveFile, readKitFile, readLiveFile,
  removeKitFile, removeLiveFile, revertKitFile, revertLiveFile, type KitPutResult, type PutResult,
} from '@/lib/live/store'
import { MAX_LIVE_FILES } from '@/lib/mcp/council-tools'
import { fillStaged, slipsFor } from '@/lib/live/upload-slip'
import { viewablePicture } from '@/lib/board/reference-resolver'
import { pipelineOrderLines, pipelineNext, pipelineStatus, nextLines, refusalLines, statusLines, readLoop, assetBrief, verifyRound, canonBlock, ontologyProfile, evaluateMechanic, faceLens } from '@/lib/board/pipeline'
import { ATLAS_IDS_MAX } from '@/lib/board/ontology-seal'
import { db } from '@/lib/db'
import { bad, byOf, errText, isMember, ok, pictureContent, strandOf, text, type Principal, type ToolResult } from './council-route-core-a'

export async function closeTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.result !== 'string') return bad('close_ticket needs id and result')
  const pictures = Array.isArray(args.pictures) ? args.pictures.filter((x): x is string => typeof x === 'string').slice(0, 50) : []
  if (!args.result.trim()) return bad('close_ticket needs a result: the pull request link, or one line saying no code was needed')
  const left = await parseLeftovers(db, args.id, args.leftovers)
  if ('error' in left) return bad(left.error)
  const r = await closeTicket(db, args.id, withLeftovers(args.result, left.line, 2000), 'mcp', new Date(), pictures)
  if (!r.ok) return bad(r.error)
  const { doctorAfterClose } = await import('@/lib/board/doctor')
  const doctor = await doctorAfterClose(db, r.ticket.id)
  return ok({ board: 'council', doctor, ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, result: r.ticket.result }, ...(r.released.length ? { released: r.released } : {}) })
}

export async function pipelineStatusTool(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  return ok(statusLines(await pipelineStatus(s.strand)).join('\n'))
}

export async function pipelineNextTool(args: Record<string, unknown>): Promise<ToolResult> {
  // No strand named: the canonical order itself, for a session with no checkout.
  if (args.strand === undefined || args.strand === '') return ok((await pipelineOrderLines()).join('\n'))
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  return ok(nextLines(await pipelineNext(s.strand)).join('\n'))
}

export async function loopChecks(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const { path, loop, error } = await readLoop(s.strand)
  const deft = loop?.deft
  if (!deft)
    return bad(error ?? `${path} holds no deft loop; run python3 council/judge/make_loop.py ${s.strand}`)
  return ok({
    strand: s.strand,
    node_types: deft.node_types ?? [],
    place: deft.place ?? null,
    checks: (deft.checks ?? []).map((c) => ({
      id: c.id,
      note: c.note ?? '',
      look: c.look ?? null,
      reads: c.reads ?? {},
      bound: c.bound ?? '',
      holds: c.holds ?? 'no',
      holds_by_hold: c.holds_by_hold ?? null,
    })),
    emits: deft.emits ?? {},
    run: deft.run ?? null,
    source: path,
  })
}

export async function assetBriefTool(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const node = typeof args.node === 'string' ? args.node : undefined
  const r = await assetBrief(s.strand, node)
  if (!r.brief) return bad(r.error ?? `${s.strand}: the brief could not be read`)
  return ok(r.brief.brief)
}

export async function assetVerify(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const round = typeof args.round === 'string' ? args.round.trim() : ''
  if (!round) return bad('asset_verify needs round: the round folder, e.g. `2026-11-09-cc-gate-look-13`')
  const v = await verifyRound(s.strand, round)
  if (!v.ok) return bad(refusalLines(v).join('\n'))
  return ok({ ok: true, judge: v.judge, refused: [], registry: v.registry, source: v.source })
}

export async function canonLookup(args: Record<string, unknown>): Promise<ToolResult> {
  const name = typeof args.name === 'string' ? args.name : ''
  const ids = name.split(',').map(t => t.trim())
  if (ids.length > 1 && ids.every(t => /^[A-Za-z0-9._:-]+$/.test(t))) {
    if (ids.length > ATLAS_IDS_MAX) return bad(`canon_lookup answers at most ${ATLAS_IDS_MAX} ids a call; ${ids.length} were asked`)
    const blocks: unknown[] = [], missing: string[] = []
    for (const id of [...new Set(ids)]) {
      const r = await canonBlock(id)
      if (r.block) blocks.push(r.block)
      else missing.push(id)
    }
    if (!blocks.length) return bad(`no canon block for any of ${missing.join(', ')}`)
    return ok({ blocks, missing })
  }
  const r = await canonBlock(name)
  if (!r.block) return bad(r.error ?? `no canon block named ${name}`)
  return ok(r.block)
}

export async function ontologyProfileTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.record === 'string' && args.record.trim()) {
    const r = await readOntologyRecord(db, args.record, typeof args.part === 'number' ? args.part : 1)
    return r.read ? ok(r.read) : bad(r.error ?? `no ontology record ${args.record}`)
  }
  const kind = typeof args.kind === 'string' ? args.kind : ''
  const path = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : undefined
  const part = typeof args.part === 'number' ? args.part : undefined
  const sha = typeof args.sha === 'string' && args.sha.trim() ? args.sha.trim() : undefined
  const p = await ontologyProfile(kind, { path, part, sha })
  if (p.error) return bad(p.error)
  return ok(p)
}

export async function mechanicEval(args: Record<string, unknown>): Promise<ToolResult> {
  const mechanic = typeof args.mechanic === 'string' ? args.mechanic : ''
  const state = args.state && typeof args.state === 'object' && !Array.isArray(args.state)
    ? (args.state as Record<string, unknown>)
    : {}
  const r = await evaluateMechanic(mechanic, state)
  if (!r.result) return bad(r.error ?? `no mechanic named ${mechanic}`)
  return ok(r.result)
}

export async function facesLens(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const l = await faceLens(s.strand)
  if (!l.faces.length)
    return bad(l.notes[0] ?? `${s.strand}: no face lens could be read from council/faces.yaml`)
  // A lesson quotes the owner on a named strand of work, so an invited member reads the lens without it.
  return ok(isMember(who) ? { ...l, faces: l.faces.map((f) => ({ ...f, lessons: [] })) } : l)
}

export type DoubtTheme = 'capable' | 'worthy' | 'enough' | 'belong' | 'other'
export const DOUBT_THEMES: { theme: DoubtTheme; test: RegExp; moving: string; step: string }[] = [
  {
    theme: 'capable',
    test: /\b(capable|capability|can'?t build|cannot build|able to build|ability|skill|know how|figure (it )?out)\b/i,
    moving: 'Under this doubt sits a wish the size of a whole world, held next to a part of you that has not yet seen one finished piece of it. The wish is real. The doubt is a guard standing in front of it.',
    step: 'Pick the smallest piece of the thing you want that one afternoon could finish, and make only that piece today. Then put it where you can see it.',
  },
  {
    theme: 'worthy',
    test: /\b(worthy|deserve|allowed|right to|who am i)\b/i,
    moving: 'Under this doubt sits a question of permission: some part of you is waiting for a signature before it will begin. Nobody has been holding that pen but you.',
    step: 'Write one sentence that begins "I am giving myself leave to" and ends with a task small enough to finish today. Do that task before you sleep.',
  },
  {
    theme: 'enough',
    test: /\b(good enough|not enough|talent|measure up|mediocre|bad at|not good)\b/i,
    moving: 'Under this doubt sits a standard set by finished work you have only seen from the outside. Every maker you admire went through a stretch of work they were ashamed of.',
    step: 'Make one rough version of the thing in twenty minutes and call it a first draft. Keep it, and do not fix it today.',
  },
  {
    theme: 'belong',
    test: /\b(belong|fit in|outsider|accepted|welcome|alone|nobody|no one)\b/i,
    moving: 'Under this doubt sits a wish for company at the table where this work gets made. The ache is a sign you want to be among people, which is a different matter from lacking the ability.',
    step: 'Tell one person you trust the single thing you are trying to build, in one sentence, and ask for nothing back.',
  },
]
export const DOUBT_OTHER = {
  moving: 'Under this doubt sits something you care about enough to be afraid for. The fear is loudest around the things that matter to you.',
  step: 'Name the thing you care about in one plain sentence, write it somewhere you will see it tomorrow, and do the first five minutes of it today.',
}

export function shamanIntake(args: Record<string, unknown>): ToolResult {
  const doubt = typeof args.doubt === 'string' ? args.doubt.trim().slice(0, 2000) : ''
  if (!doubt) return bad('shaman_intake needs doubt: the doubt in his or her own words')
  const hit = DOUBT_THEMES.find((t) => t.test.test(doubt))
  const r = hit ?? { theme: 'other' as DoubtTheme, ...DOUBT_OTHER }
  return ok({ board: 'council', face: 'shaman', theme: r.theme, doubt, underneath: r.moving, next_step: r.step })
}


export async function putContentTool(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_CONTENT_FILES) : []
  if (files.length === 0) return bad('put_content needs files: [{path, text} or {path, base64}]')
  try {
    const r = await putContent(files as never, args.dry === true)
    const out = { board: 'council', dry: args.dry === true, by: byOf(args), ...r }
    const wrote = r.results.some(x => x.status !== 'refused')
    return r.mismatched.length || !wrote ? { content: [text(out)], isError: true } : ok(out)
  } catch (e) { return bad(errText(e)) }
}

export async function postTicketTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  try {
    const r = await postChatTicket(db, { ...args, postedAs: authorStamp(who, byOf(args)) })
    return r.ok ? ok({ board: 'council', ticket: { id: r.id, lane: r.lane, state: r.state, goal: r.goal }, ...(r.build ? { build: r.build } : {}) })
      : r.remedy ? { content: [text({ error: r.error, ...r.remedy })], isError: true } : bad(r.error)
  } catch (e) { return bad(errText(e)) }
}

/**
 * opts.steward: the caller is a world steward and every path is already held to their world (world-stewards.ts). Their
 * plantings are not Wendell's ticketed work and their words are not his house voice, so the ticket lock and the voice
 * gate do not read them. The inheritance gate still does.
 */
export async function putLiveFiles(args: Record<string, unknown>, opts: { steward?: boolean } = {}): Promise<ToolResult> {
  const sent = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (sent.length === 0) return bad('put_live_files needs files: [{path, text}, {path, base64} or {path, sha}]')
  const filled = await fillStaged(sent, isText)
  if (!filled.ok) return filled.upload ? { content: [text({ error: filled.error, ...filled.upload })], isError: true } : bad(filled.error)
  const files = filled.files
  const by = byOf(args)
  const { ticketLock } = await import('@/lib/live/ticket-lock')
  const lock = opts.steward ? { ok: true as const, ticket: undefined } : await ticketLock('put_live_files',
    files.map((raw) => { const p = ((raw ?? {}) as Record<string, unknown>).path; return typeof p === 'string' ? p.trim() : '' }),
    args.ticket, (id) => db.workTicket.findUnique({ where: { id }, select: { id: true, state: true } }))
  if (!lock.ok) return bad(lock.error)
  // The inheritance gate (inheritance-boundary.ts): a governed game's canonical files publish only when the knowledge
  // they must inherit is retrieved, bound into these bytes and shown running. Candidate paths stay exploratory.
  const { gatePublication } = await import('@/lib/work/inheritance-boundary')
  const gate = await gatePublication(files.map((raw) => {
    const f = (raw ?? {}) as Record<string, unknown>
    const path = typeof f.path === 'string' ? f.path.trim() : ''
    const text = typeof f.text === 'string' ? f.text : typeof f.base64 === 'string' && /[.]html?$/i.test(path)
      ? Buffer.from(f.base64, 'base64').toString('utf8') : undefined
    return { path, text }
  }), args.inheritance as never)
  if (!gate.ok) return bad(gate.error)
  // The voice gate (live/copy-gate.ts, voice-gate-coverage-1): a page whose player copy hits the scan is refused whole.
  const { copyGate } = await import('@/lib/live/copy-gate')
  const voice = opts.steward ? null : copyGate(files.map((raw) => {
    const f = (raw ?? {}) as Record<string, unknown>
    return { path: typeof f.path === 'string' ? f.path.trim() : '', ...(typeof f.text === 'string' ? { text: f.text } : {}) }
  }))
  if (voice) return bad(voice)
  // The pin guard (live/pins.ts): a page that loads a file by its exact sha shows nothing once the file alone changes.
  const { pinned } = await import('@/lib/live/pins')
  const pins = await pinned(files as Record<string, unknown>[], opts.steward)
  if (pins) return bad(pins)
  const published: PutResult[] = [], refused: string[] = []
  for (const raw of files) {
    const f = (raw ?? {}) as Record<string, unknown>
    const path = typeof f.path === 'string' ? f.path.trim() : ''
    const why = livePathError(path)
    if (why) { refused.push(why); continue }
    let bytes: Uint8Array
    if (typeof f.text === 'string') bytes = new TextEncoder().encode(f.text)
    else if (typeof f.base64 === 'string') bytes = new Uint8Array(Buffer.from(f.base64, 'base64'))
    else { refused.push(`${path}: send text or base64`); continue }
    try { published.push(await putLiveFile(path, bytes, by, lock.ticket)) } catch (e) { refused.push(errText(e)) }
  }
  if (!refused.length) for (const g of gate.receipts) {
    try { published.push(await putLiveFile(`${g.game}/inheritance-receipt.json`, new TextEncoder().encode(JSON.stringify(g.receipt, null, 1)), 'inheritance-gate')) }
    catch (e) { refused.push(errText(e)) }
  }
  // A put whose `by` names a store record (`chatgpt:<record id>`) links the game to that record, so the BAR that built
  // it can be walked to from the game (graph_neighbors live:<game>). A missing link never refuses the put.
  const games = new Set<string>()
  for (const p of published) {
    const e = liveBuiltBy(p.path, by)
    if (!e || games.has(e.from)) continue
    games.add(e.from)
    try { if (await latestDoc('council', 'records', e.to.slice('record:'.length))) await writeEdges(db, [e], 'live') } catch { /* the files are live */ }
  }
  // The ticket it was published under is linked too, so a live page walks back to its work.
  const worked = published.map((p) => liveUnderTicket(p.path, lock.ticket)).filter((e) => e !== null)
  if (worked.length) try { await writeEdges(db, [...new Map(worked.map((e) => [e.from, e])).values()], 'live') } catch { /* the files are live */ }
  const out = { published, refused, ...(lock.ticket ? { ticket: lock.ticket } : {}) }
  return published.length ? ok(out) : { content: [text(out)], isError: true }
}

export async function readLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = livePathError(path)
  if (why) return bad(why)
  const got = await readLiveFile(path)
  if (!got) return bad(`${path}: not live (list_live_files shows what is)`)
  const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
  const meta = { path, sha: got.entry.sha, type: got.entry.type, at: got.entry.at, url: liveUrl(path) }
  // A live picture is answered as image content beside its public link, so a model sees it instead of base64 text.
  if (/^image\/(png|jpeg|gif|webp)$/.test(got.entry.type ?? '')) {
    const view = await viewablePicture(Buffer.from(bytes), got.entry.type)
    // base64 stays in the text for callers that save the bytes; the image block is what a model looks at.
    return { content: [text({ ...meta, base64: Buffer.from(bytes).toString('base64'), ...(view.preview ? { preview: `${view.edge}px WebP view` } : {}) }),
      pictureContent(view.bytes, view.type)], isError: false }
  }
  return ok({ ...meta,
    ...(isText(path) ? { text: new TextDecoder().decode(bytes) } : { base64: Buffer.from(bytes).toString('base64') }) })
}

export async function revertLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const sha = typeof args.sha === 'string' ? args.sha.trim() : ''
  if (!/^[0-9a-f]{64}$/.test(sha)) return bad('revert_live_file needs sha: a 64-character sha256 from list_live_files')
  try { return ok(await revertLiveFile(path, sha, byOf(args))) } catch (e) { return bad(errText(e)) }
}

export async function removeLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = livePathError(path)
  if (why) return bad(why)
  try { return ok(await removeLiveFile(path)) } catch (e) { return bad(errText(e)) }
}

/** One slip per file, so a shell can send bytes a tool call cannot carry (src/lib/live/upload-slip.ts). */
export function openUpload(args: Record<string, unknown>): ToolResult {
  const files = (Array.isArray(args.files) ? args.files : []) as ({ sha?: unknown; size?: unknown } | null)[]
  if (files.length === 0 || files.length > MAX_LIVE_FILES) return bad(`open_upload needs files: [{sha, size}], 1 to ${MAX_LIVE_FILES}`)
  try {
    return ok({ ...slipsFor(files.map((f) => ({ sha: f?.sha, size: f?.size }))), then: 'Publish with put_live_files or put_kit_files, files: [{path, sha}].' })
  } catch (e) { return bad(errText(e)) }
}

export async function putKitFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const sent = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (sent.length === 0) return bad('put_kit_files needs files: [{path, text}, {path, base64} or {path, sha}]')
  const filled = await fillStaged(sent, isKitText)
  if (!filled.ok) return filled.upload ? { content: [text({ error: filled.error, ...filled.upload })], isError: true } : bad(filled.error)
  const files = filled.files
  const by = byOf(args)
  const kept: KitPutResult[] = [], refused: string[] = []
  for (const raw of files) {
    const f = (raw ?? {}) as Record<string, unknown>
    const path = typeof f.path === 'string' ? f.path.trim() : ''
    const why = kitPathError(path)
    if (why) { refused.push(why); continue }
    let bytes: Uint8Array
    if (typeof f.text === 'string') bytes = new TextEncoder().encode(f.text)
    else if (typeof f.base64 === 'string') bytes = new Uint8Array(Buffer.from(f.base64, 'base64'))
    else { refused.push(`${path}: send text or base64`); continue }
    try { kept.push(await putKitFile(path, bytes, by)) } catch (e) { refused.push(errText(e)) }
  }
  const out = { kept, refused }
  return kept.length ? ok(out) : { content: [text(out)], isError: true }
}

export async function readKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = kitPathError(path)
  if (why) return bad(why)
  const got = await readKitFile(path)
  if (!got) return bad(`${path}: not in the kit (list_kit_files shows what is)`)
  const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
  return ok({ path, sha: got.entry.sha, type: got.entry.type, at: got.entry.at, ...(got.entry.by ? { by: got.entry.by } : {}),
    ...(isKitText(path) ? { text: new TextDecoder().decode(bytes) } : { base64: Buffer.from(bytes).toString('base64') }) })
}

export async function revertKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const sha = typeof args.sha === 'string' ? args.sha.trim() : ''
  if (!/^[0-9a-f]{64}$/.test(sha)) return bad('revert_kit_file needs sha: a 64-character sha256 from list_kit_files')
  try { return ok(await revertKitFile(path, sha, byOf(args))) } catch (e) { return bad(errText(e)) }
}

export async function removeKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = kitPathError(path)
  if (why) return bad(why)
  try { return ok(await removeKitFile(path)) } catch (e) { return bad(errText(e)) }
}
