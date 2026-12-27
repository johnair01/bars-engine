import { compostLivingArchitecture1A } from '@/lib/board/foundry-visual-compost'
import { reviewedBibleAssociation } from '@/lib/board/foundry-bible-backfill'
import { registerReviewedStoredReference } from '@/lib/board/foundry-stored-registration'
/**
 * The Council Board's MCP server (six-faces-council docs/mcp-board.md).
 *
 * One https endpoint every environment can mount — FreeMilk, Claude Code, Codex, Cursor, Gemini, Freebuff — for the
 * rows, pictures and board documents that used to need a shell. It speaks the Streamable HTTP transport's JSON shape
 * and holds no package of its own: a client POSTs JSON-RPC, this route answers JSON, and a row goes through the same
 * `sessionWrite` call as POST /api/board/session-writes, so the row rule, the picture gate and the seal are the board's
 * own and a refused row comes back with the sentence that refused it.
 *
 * Pictures are stored by their sha256 (src/lib/board/picture-store.ts) and named at
 * `/board/stills/sha/<sha256>.<ext>`, the link the seal reads. The art index beside the manifest lets a client with no
 * checkout list what the server stored; council/callsheets/stills/ART.jsonl on main stays the record.
 *
 * It serves MCP 2026-07-28 (stateless: server/discover, a version in each request's _meta) and the older
 * versions that open with initialize, on the same endpoint. It publishes the council skill over the skills extension
 * (src/lib/mcp/skills.ts): skills/list, skills/get and resources/read on skill:// URIs.
 *
 * Auth is COUNCIL_MENU_TOKEN, as `Authorization: Bearer <key>`, a bare header or `?token=`, the same three shapes
 * src/lib/council/token.ts reads for every other council call. A claude.ai connector signs in with OAuth instead
 * (src/lib/mcp-oauth, /api/mcp/oauth/*): its access token is a Bearer token naming this endpoint as its audience, and
 * a 401 carries the WWW-Authenticate header that points the client at the sign-in (RFC 9728).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { characterRigRefusal } from '@/lib/board/character-rig'
import { GPU_TOOL_NAMES } from '@/lib/work/remote-gpu/gateway'
import { executionGrant, executionTool, laneForToken } from '@/lib/work/execution-access'
import { KAGGLE_TOOLS, kaggleGrant, kaggleTool } from '@/lib/work/kaggle-mcp'
import { CapabilityRefusal } from '@/lib/work/capability-profile'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { givenToken, tokenMatches } from '@/lib/council/token'
import { memberToolAllowed, oauthConfigured, READ_ONLY_TOOLS, resourceMetadataUrl, SCOPE, SCOPE_READ, toolAllowedFor, verifyAccessToken } from '@/lib/mcp-oauth'
import { MAX_DOCS, MAX_IDS, MAX_LIVE_FILES, MAX_ROWS, ROW_DATA, STRAND, TOOLS } from '@/lib/mcp/council-tools'
import { laneForWorkToken } from '@/lib/work/lanes'
import { memberCanReadTicket, memberTicketRefusal, resolveCouncilAccess, type CouncilMemberScope } from '@/lib/council/access'
import { getContract, listApplicableMoves, getFixture } from '@/lib/cultivation/contract/gateway'
import { createHash } from 'node:crypto'
import { type SessionDoc } from '@/lib/board/session-write'
import { readAlignment, storeLookup } from '@/lib/board/bar-alignment'
import { sessionWrite } from '@/lib/board/session-write'
import { sessionWriteGoverned } from '@/lib/board/session-write-governed'
import { closeTicket, steerTicket } from '@/lib/work/queue'
import { parseLeftovers, withLeftovers } from '@/lib/work/leftovers'
import { postChatTicket } from '@/lib/work/chat-ticket'
import { amendTicket, correctionsOf } from '@/lib/work/amend'
import { contractGaps, contractLine, contractOf } from '@/lib/work/contract'
import { readOntologyRecord } from '@/lib/board/ontology-records'
import { authorStamp, chatVia } from '@/lib/board/author'
import { workLaneGrant } from '@/lib/work/chatgpt-lane'
import { afterBoardSave, checkChatAnswer } from '@/lib/board/chat-answer'
import { actorOf, buildMoveLog, moveKey, MOVES, readLedger, recordArgs, withParentFrame, type LedgerDb } from '@/lib/board/move-log'
import { checkMove, frameOf, lateMoves, type LateMove, nextMove, parseMoveRecord } from '@/lib/board/move-rules'
import { receiptDocs, rollGate, rollOpenUp, rollView, storedReceiptIds, withServerRolls } from '@/lib/board/ea-roll'
import { barMintedEdge, edgesOfRow } from '@/lib/board/edges'
import { isLook } from '@/lib/board/session-write'
import { gateRow, type GateStore } from '@/lib/board/row-gate'
import { backfillEdges, edgesAfterWrite, goalFrontier, listGoals, neighbours, writeEdges } from '@/lib/board/edges-db'
import { liveBuiltBy, liveUnderTicket } from '@/lib/board/edges'
import { chargeDryRun, chargeOfNode, lookRecordDryRun } from '@/lib/board/charge-db'
import { agentOfSource, buildAward, priorSettlement } from '@/lib/board/award'
import { COLORLESS_ORIGIN_SOURCE } from '@/lib/economy/colorless'
import { boardOwnerId } from '@/lib/board/owner'
import { chatRuling, isOwnerSignIn, ownerRefusal } from '@/lib/board/look-app/owner-ruling'
import { MAX_CONTENT_FILES, putContent } from '@/lib/board/put-content'
import { findDocs, findDocsPage, findResearch, headsAudit, latestDoc, latestSavedAt, latestSource, listResearchFiles, listResearchReferences } from '@/lib/board/store'
import type { DocMatch } from '@/lib/board/find-docs'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, MODEL_TYPE, publishFoundryEvidence, verifiedReference }
  from '@/lib/board/foundry-images'
import { readFoundryAttachment } from '@/lib/board/foundry-attachments'
import { decodePicture, valueAt } from '@/lib/board/pictures'
import { checkVisible, listOpen, readAnswers } from '@/lib/board/mcp-reads'
import { lookUrl } from '@/lib/board/look-app/link'
import { carryForwardNote, impliedPredecessors, inheritRecordLinks, lookStrand, normaliseSupersedes, recordsServed, type Predecessor } from '@/lib/board/look-lineage'
import { closeRead, closeSay } from '@/lib/close/chat'
import { LOOK_RESOURCE, LOOK_TOOLS, answerLook, askLook, confirmRemove, readLookResource, showLook, type AppResult }
  from '@/lib/board/look-app/look'
import {
  isKitText, isText, kitPathError, listKitFiles, listLiveFiles, livePathError, liveUrl, putKitFile, putLiveFile, readKitFile, readLiveFile,
  removeKitFile, removeLiveFile, revertKitFile, revertLiveFile, type KitPutResult, type PutResult,
} from '@/lib/live/store'
import { MAX_PICTURE_BYTES, listPictures, liftInlinePictures, readPictureBytes, sha256Of, shaFromUrl, storePicture, type StoredPicture }
  from '@/lib/board/picture-store'
import { referencePictureBytes, ReferenceReadError, resolveReference, viewablePicture } from '@/lib/board/reference-resolver'
import { listSkills, readSkillFile, skillEntry, parseSkillUri, SERVED } from '@/lib/mcp/skills'
import { bookQuests, listBooks } from '@/lib/mcp/book-quests'
import { bookManifest, bookRead } from '@/lib/mcp/book-read'
import {
  assetBrief, canonBlock, evaluateMechanic, faceLens, nextLines, ontologyProfile, pipelineNext, pipelineOrderLines, pipelineStatus,
  readLoop, refusalLines, statusLines, verifyRound,
} from '@/lib/board/pipeline'
import { ATLAS_IDS_MAX } from '@/lib/board/ontology-seal'
import { callSpriteTool, SPRITE_TOOLS } from '@/lib/wa/sprite-tools'
import { callFoundryTool, FOUNDRY_TOOLS } from '@/lib/mcp/foundry-tools'
import { callFoundryFileTool, FOUNDRY_FILE_TOOLS } from '@/lib/mcp/foundry-file-tools'
import { ASSET_FOUNDRY_TOOLS, callAssetFoundryTool, resolveAssetAnswer } from '@/lib/mcp/asset-foundry-tools'
import { LEDGER_MCP_TOOLS, callLedgerMcpTool } from '@/lib/mcp/ledger-tools'
import { LOOP_TOOLS, callLoopMcpTool } from '@/lib/mcp/loop-tools'
import { CUSTOM_BAR_MCP_TOOLS, callCustomBarMcpTool } from '@/lib/mcp/custom-bars'
import { BAR_QUERY_TOOLS, BAR_QUERY_TOOL_NAMES, callBarQueryTool, type Deps as BarQueryDeps } from '@/lib/mcp/bar-query'

import {
  BOARD_DOC_COLLECTIONS,
  BOX_TOOLS,
  CACHE,
  CAPABILITIES,
  DESIGN_FACES,
  GATE_ENFORCE_FROM,
  INSTRUCTIONS,
  LOOP_TOOL_NAMES,
  META_VERSION,
  MODERN_VERSIONS,
  NO_STORE,
  PROTOCOL_VERSIONS,
  Principal,
  RpcId,
  SERVER_NAME,
  SERVER_VERSION,
  SKILLS_EXT,
  ToolContent,
  ToolResult,
  authenticate,
  bad,
  boardGateStore,
  byOf,
  dynamic,
  errText,
  extensionAllowed,
  findRecords,
  isDesignLook,
  isLaneReceipt,
  isMember,
  listPicturesTool,
  listResearchImages,
  memberScopeOf,
  modelContent,
  namesDesignFace,
  notInvited,
  ok,
  pictureContent,
  postBoardDocs,
  postRows,
  privateReferenceRefused,
  publishResearchImage,
  putPicture,
  readPicture,
  readResearchModel,
  readRows,
  registerExistingBibleReference,
  researchPage,
  resolveReferenceTool,
  rpcError,
  rpcResult,
  runtime,
  scopeOf,
  searchResearch,
  skillsMethod,
  strandOf,
  text,
  toClaudeTeam,
  toolAllowedForWho,
  unauthorized,
  unsealedPass,
} from './council-route-core-a'

/** Whether a record, row or ticket an award names is in the store; null for a kind the store cannot look up. */
async function awardNodeFound(node: string): Promise<boolean | null> {
  const type = node.slice(0, node.indexOf(':')), id = node.slice(type.length + 1)
  if (type === 'ticket') return !!(await db.workTicket.findUnique({ where: { id }, select: { id: true } }))
  if (type !== 'record' && type !== 'row') return null
  return !!(await db.boardDocHead.findFirst({ where: { board: 'council', collection: type === 'record' ? 'records' : 'rows', docId: id }, select: { docId: true } }))
}

/** The stored records that could already hold a charge: the award at its own id, the event's record, and awards citing the work. */
async function settlementDocs(docId: string, target: string, event: string | null) {
  const ids = new Set([docId])
  if (event) {
    if (event.startsWith('record:')) ids.add(event.slice('record:'.length))
    const cites = await db.boardEdge.findMany({ where: { board: 'council', toNode: { in: [target, event] }, kind: 'cites', retiredAt: null,
      fromNode: { startsWith: 'record:award-' } }, select: { fromNode: true } })
    for (const e of cites) ids.add(e.fromNode.slice('record:'.length))
  }
  const docs = await Promise.all([...ids].map(async id => ({ docId: id, doc: await latestDoc('council', 'records', id) })))
  return docs.flatMap(({ docId, doc }) => (doc ? [{ docId, data: doc as Record<string, unknown> }] : []))
}

/**
 * award_vibeulon: one call for a felt shift on a piece of work (src/lib/board/award.ts). Dry unless the board owner's own
 * sign-in asks for a live write: a vibeulon speaks for his economy, so no agent token and no other player writes one.
 */
export async function awardVibeulonTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const owner = boardOwnerId()
  const own = who.via === 'oauth' && who.scope === SCOPE && !!owner && who.playerId === owner
  const wantsLive = args.dry === false
  const reporterId = who.via === 'oauth' ? who.playerId
    : (typeof args.reporter === 'string' && args.reporter.trim() ? args.reporter.trim() : owner)
  if (!reporterId) return bad('award_vibeulon needs reporter: the player who felt the shift (no board owner is configured)')
  const input = { target: typeof args.target === 'string' ? args.target : '', dissatisfaction: args.dissatisfaction,
    satisfaction: args.satisfaction, vector: args.vector, channel: args.channel, from: args.from, to: args.to, note: args.note,
    delta: args.delta, emotion: args.emotion, event: args.event,
    reporter: { kind: 'player' as const, id: reporterId }, at: new Date().toISOString() }
  const first = buildAward(input)
  if (!first.ok) return bad(`award_vibeulon: ${first.errors.join('; ')}`)
  // Who did the work (Wendell, 2026-12-16: "The agent that did the work gets the vibeulon"): the caller's `agent`, else
  // the ticket's lane, else the agent stamped on the record's or row's first save.
  const [type, ...rest] = first.award.target.split(':'); const id = rest.join(':')
  let targetFound: boolean | null = null
  let agent: string | null = typeof args.agent === 'string' && args.agent.trim() ? args.agent.trim() : null
  let agentFrom: string | null = agent ? 'given' : null
  if (type === 'record' || type === 'row') {
    const collection = type === 'record' ? 'records' : 'rows'
    const head = await db.boardDocHead.findFirst({ where: { board: 'council', collection, docId: id }, select: { docId: true } })
    targetFound = !!head
    if (head && !agent) {
      const save = await db.boardSave.findFirst({ where: { board: 'council', collection, docId: id }, orderBy: { receivedAt: 'asc' }, select: { source: true } })
      agent = agentOfSource(save?.source); if (agent) agentFrom = 'first save'
    }
  } else if (type === 'ticket') {
    const t = await db.workTicket.findUnique({ where: { id }, select: { id: true, lane: true } })
    targetFound = !!t
    if (t && !agent && t.lane) { agent = t.lane; agentFrom = 'ticket lane' }
  }
  const built = agent ? buildAward({ ...input, agent }) : first
  if (!built.ok) return bad(`award_vibeulon: ${built.errors.join('; ')}`)
  const a = built.award
  const event = a.charge.event ?? null
  const eventFound = event === null ? null : event === a.target ? targetFound : await awardNodeFound(event)
  const prior = priorSettlement(a, await settlementDocs(a.docId, a.target, event))
  if (prior.state === 'conflict') return bad(`award_vibeulon: ${prior.why}`)
  const already = prior.state === 'settled'
  const answer = { board: 'council', docId: a.docId, target: a.target, targetFound, mints: a.mints, why: a.why, charge: a.charge,
    vibeulons: a.vibeulons, count: a.vibeulons.length, holder: a.holder, agent, agentFrom, edges: a.edges, already,
    ...(event ? { event, eventFound } : {}), ...(already ? { settledBy: prior.docId } : {}) }
  if (!wantsLive || already) return ok({ ...answer, dry: true,
    ...(already ? { note: `${prior.why} Nothing new to write.` } : {}) })
  if (!own) return ok({ ...answer, dry: true, refused: 'A live award is the board owner\'s own: only his own sign-in writes one. This is the dry run.' })
  if (targetFound === false) return bad(`award_vibeulon: ${a.target} is not in the store, so the award would cite nothing`)
  if (eventFound === false) return bad(`award_vibeulon: the event ${event} is not in the store, so the charge has no moment to settle`)
  const source = authorStamp(who, byOf(args))
  const writes: SessionDoc[] = [{ collection: 'records', docId: a.docId, mode: 'set', data: a.data }]
  const result = await sessionWrite(db, writes, false, undefined, undefined, source)
  const edgeErrors = await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  return ok({ ...answer, dry: false, ...result, postedAs: source, ...(edgeErrors.length ? { edgeErrors } : {}) })
}

/**
 * answer_row: his answer given in a chat, saved on an open Council question (src/lib/board/chat-answer.ts). An answer is
 * his ruling, so only the board owner's own sign-in writes one; an agent token or another player is refused outright.
 * A live save also carries his quoted words and `artifactShown` (look-app/owner-ruling.ts); a dry check needs neither.
 */
export async function answerRowTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return bad('answer_row needs id: the question row he answered')
  if (!boardOwnerId()) return bad('answer_row: no board owner is configured (BOARD_OWNER_PLAYER_ID)')
  if (who.via !== 'oauth' || !isOwnerSignIn(who)) return bad(ownerRefusal('answer_row', who))
  const lane = workLaneGrant(who)?.lane
  const ruling = args.dry === true ? null : chatRuling(args, who, lane)
  if (ruling && 'error' in ruling) return bad(`answer_row: ${ruling.error}`)
  const data: Record<string, unknown> = { savedAt: new Date().toISOString(), via: ruling?.via ?? chatVia(who.clientId, lane) }
  if (args.choice !== undefined) data.choice = args.choice
  if (args.steer !== undefined) data.steer = args.steer
  const check = await checkChatAnswer(id, data)
  if (!check.ok) return bad(`answer_row: ${check.error}`)
  const answer = { board: 'council', id, choice: check.data.choice ?? null, label: check.label,
    steer: check.data.steer ?? null, via: check.data.via }
  if (args.dry === true) return ok({ ...answer, dry: true })
  const source = authorStamp(who)
  const doc = { ...check.data, quotedAuthority: ruling?.quotedAuthority, artifactShown: true }
  const row = await db.boardSave.create({ data: { board: 'council', collection: 'questions', docId: id, data: doc as object,
    recordedAt: null, record: null, source }, select: { receivedAt: true } })
  const work = await afterBoardSave('council', 'questions', id, doc)
  return ok({ ...answer, dry: false, savedAt: row.receivedAt, postedAs: source, ...(work ? { work } : {}) })
}

/**
 * log_move: a thread's basic-move result as a record that cites its ticket (src/lib/board/move-log.ts). With `bar`, the
 * move made that BAR with create_custom_bar: the record cites it, and the graph links the BAR to its colorless vibeulon
 * (NPG-14).
 */
/** A BAR's parent, for withParentFrame: a new BAR frame nests in its parent BAR's frame when that frame is on the ticket. */
export const parentIdOf = async (barId: string): Promise<string | null> =>
  (await db.customBar.findUnique({ where: { id: barId }, select: { parentId: true } }))?.parentId ?? null

/** The ticket's player-facing creator type, for actorOf (NPG-1 agent players are `agent`). */
export const creatorTypeOf = async (playerId: string): Promise<string | null> =>
  (await db.player.findUnique({ where: { id: playerId }, select: { creatorType: true } }))?.creatorType ?? null

export async function logMoveTool(input: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  // The EA d20 rolls live here, in the native move operation (agent-first-ea-d20-native-roll-author-ruling-001):
  // `roll: true` on an Open Up rolls (or replays) the two server rolls before the record is checked (src/lib/board/ea-roll.ts).
  let args = input
  let rolled: ReturnType<typeof rollView> | null = null
  let receiptIds: string[] = []
  const rollEdgeErrors: string[] = []
  if (input.roll !== undefined) {
    if (input.roll !== true) return bad('log_move: roll is true or absent')
    if (moveKey(input.move) !== 'openUp') return bad('log_move: roll belongs to an Open Up; the two rolls fill its q2 and q4')
    if (input.rolls !== undefined) return bad('log_move: with roll: true the server rolls; send no rolls of your own')
    const ticketId = typeof input.ticket === 'string' ? input.ticket.trim().replace(/^ticket:/, '') : ''
    if (!ticketId || !(await db.workTicket.findUnique({ where: { id: ticketId }, select: { id: true } })))
      return bad(`log_move: ${ticketId || 'the ticket'} is not a ticket the store holds; nothing rolled`)
    const actor = await actorOf(who, input.agent, creatorTypeOf)
    const gate = rollGate(actor, who.via === 'oauth' ? who.playerId : undefined)
    const frame = typeof input.frame === 'string' && input.frame.trim() ? input.frame.trim() : 'root'
    // An Open Up that is out of order on this frame rolls nothing: the order is checked before a die is drawn. A frame
    // that already holds its receipts replays them, so a retried call still answers after the frame moved on.
    if ((await storedReceiptIds(db, ticketId, frame)).length < 2) {
      const ledger = await readLedger(db as unknown as LedgerDb, ticketId)
      const probe = await withParentFrame(ledger, { move: 'openUp', frame,
        ...(typeof input.parentFrame === 'string' ? { parentFrame: input.parentFrame } : {}) }, parentIdOf)
      const order = checkMove(ledger, probe, { actor }, { orderOnly: true })
      if (!order.ok) return bad(`log_move refused, nothing rolled: ${order.reasons.join('; ')}. next_move says: ${JSON.stringify(nextMove(ledger, frame))}`)
    }
    const source = authorStamp(who, byOf(input))
    const named = typeof input.agent === 'string' && input.agent.trim() ? input.agent.trim().slice(0, 80) : byOf(input)
    const outcome = await rollOpenUp(db, { ticket: ticketId, frame, actor, roller: named ?? (actor === 'agent' ? 'agent' : 'player'),
      source, locked: gate })
    if (!outcome.ok) return bad(`log_move: ${outcome.error}`)
    rolled = rollView(outcome)
    receiptIds = outcome.receipts.map(r => r.receiptId)
    if (!outcome.replayed) {
      rollEdgeErrors.push(...await edgesAfterWrite(db, receiptDocs(outcome.receipts), receiptIds.map(id => `records/${id}`), source)
        .catch((e): string[] => [`roll receipt edges not written: ${e instanceof Error ? e.message : String(e)}`]))
    }
    args = withServerRolls(input, outcome)
  }
  const result = await logMoveChecked(args, who, receiptIds)
  if (!rolled) return result
  const first = result.content[0]
  const textOut = first && first.type === 'text' ? first.text : ''
  if (result.isError) return bad(`${textOut} | rolled: ${JSON.stringify(rolled)}`)
  return ok({ ...(JSON.parse(textOut) as Record<string, unknown>), rolled, ...(rollEdgeErrors.length ? { rollEdgeErrors } : {}) })
}

async function logMoveChecked(args: Record<string, unknown>, who: Principal, receiptIds: string[] = []): Promise<ToolResult> {
  // NPG-15: the move record (what this move carries) is checked against the ticket's ledger before anything is written.
  const parsed = parseMoveRecord(recordArgs(args.move, args))
  const built = buildMoveLog({ ticket: args.ticket, move: args.move, result: args.result, agent: args.agent,
    pendingAward: args.pendingAward, bar: args.bar, record: parsed.ok ? parsed.record : undefined, receipts: receiptIds, at: new Date().toISOString() })
  if (!built.ok) return bad(`log_move: ${built.errors.join('; ')}`)
  if (!parsed.ok) return bad(`log_move refused: ${parsed.reasons.join('; ')}`)
  const t = await db.workTicket.findUnique({ where: { id: built.ticket }, select: { id: true } })
  if (!t) return bad(`log_move: ${built.ticket} is not a ticket the store holds`)

  let barEdge: ReturnType<typeof barMintedEdge> | null = null
  if (built.bar) {
    const bar = await db.customBar.findUnique({ where: { id: built.bar }, select: { id: true } })
    if (!bar) return bad(`log_move: ${built.bar} is not a BAR the store holds`)
    const vib = await db.vibulon.findFirst({ where: { originSource: COLORLESS_ORIGIN_SOURCE, originId: built.bar },
      orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } })
    if (vib) barEdge = barMintedEdge(built.bar, vib.id)
  }
  const barInfo = built.bar ? { bar: built.bar, ...(barEdge?.to ? { vibeulon: barEdge.to.slice('vibeulon:'.length) } : {}) } : {}
  const already = !!(await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true } }))
  let late: LateMove[] = []
  // The same record logged twice is the same record; anything new is checked against the ledger, dry or live.
  if (!already) {
    const ledger = await readLedger(db as unknown as LedgerDb, built.ticket)
    const record = await withParentFrame(ledger, parsed.record, parentIdOf)
    const verdict = checkMove(ledger, record, { actor: await actorOf(who, args.agent, creatorTypeOf) })
    if (!verdict.ok) return bad(`log_move refused, nothing written: ${verdict.reasons.join('; ')}. next_move says: ${JSON.stringify(nextMove(ledger, frameOf(record)))}`)
    if (record !== parsed.record) Object.assign(built.data.provenance as Record<string, unknown>, { record })
    // A Wake Up or Open Up written after the building began says so on this record and in the answer; it is never refused.
    late = lateMoves([...ledger, { ...record, loggedAt: String((built.data.provenance as { at?: unknown }).at) }], frameOf(record))
    if (late.length) Object.assign(built.data.provenance as Record<string, unknown>, { late })
  }
  const answer = { board: 'council', docId: built.docId, move: built.move, ticket: built.ticket, already, path: built.data.path, ...barInfo, ...(late.length ? { late } : {}) }
  if (args.dry !== false || already) return ok({ ...answer, dry: true, ...(already ? { note: 'This move is already logged.' } : {}) })
  const source = authorStamp(who, byOf(args))
  const writes: SessionDoc[] = [{ collection: 'records', docId: built.docId, mode: 'set', data: built.data }]
  const result = await sessionWrite(db, writes, false, undefined, undefined, source)
  const edgeErrors: string[] = await edgesAfterWrite(db, writes, result.written, source).catch((): string[] => [])
  if (barEdge) {
    try { await writeEdges(db, [barEdge], source) }
    catch (e) { edgeErrors.push(`${barEdge.from} ${barEdge.kind} ${barEdge.to}: edge not written (${e instanceof Error ? e.message : String(e)})`) }
  }
  const head = await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true } })
  const closingRead = answer.move === 'showUp'
    ? await (await import('@/lib/board/closing-read-db')).askClosingRead(db, answer.ticket, String(args.result ?? ''), source) : null
  return ok({ ...answer, dry: false, ...result, readBack: !!head, postedAs: source, ...(closingRead ? { closingRead } : {}), ...(barEdge ? { barEdge } : {}), ...(edgeErrors.length ? { edgeErrors } : {}) })
}

export async function listTickets(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const lane = typeof args.lane === 'string' && args.lane ? args.lane : undefined
  const state = typeof args.state === 'string' && args.state ? args.state : undefined
  const words = typeof args.query === 'string' ? args.query.trim().split(/\s+/).filter(Boolean).slice(0, 8) : []
  const take = typeof args.limit === 'number' ? Math.max(1, Math.min(Math.floor(args.limit), 100)) : 100
  const cursor = typeof args.cursor === 'string' && args.cursor.trim() ? args.cursor.trim() : undefined
  const memberScope = isMember(who) ? memberScopeOf(who) : null
  if (memberScope && memberScope.lanes.length === 0) return ok({ board: 'council', tickets: [], next: null })
  const laneScope = memberScope
    ? [{ OR: [{ lane: { in: memberScope.lanes } }, { lanes: { hasSome: memberScope.lanes } }] }]
    : []
  const allowed: Array<{
    id: string; title: string; brief: string; basis: unknown; lane: string; lanes: string[];
    state: string; claimedBy: string | null; attempts: number; result: string | null; createdAt: Date;
  }> = []
  let cursorForBatch = cursor
  while (allowed.length <= take) {
    const batch = await db.workTicket.findMany({
      where: { AND: [{ lane, state }, { lane: { not: EXECUTION_LANE } }, ...laneScope, ...words.map(w => ({ title: { contains: w, mode: 'insensitive' as const } }))] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: take + 1, ...(cursorForBatch ? { cursor: { id: cursorForBatch }, skip: 1 } : {}),
      select: { id: true, title: true, brief: true, basis: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true, result: true, createdAt: true } })
    if (batch.length === 0) break
    allowed.push(...(memberScope
      ? batch.filter((t) => memberCanReadTicket(memberScope, { lane: t.lane, lanes: t.lanes, basis: t.basis }))
      : batch))
    // A full take+1 batch may have lost rows to the personal-ticket filter; read on so older allowed tickets are
    // not hidden behind it. Stop once there is a full page plus one for lookahead, or the queue runs out.
    if (allowed.length > take || batch.length <= take) break
    cursorForBatch = batch[batch.length - 1].id
  }
  const page = allowed.slice(0, take)
  const next = allowed.length > take ? page[page.length - 1].id : null
  return ok({ board: 'council', tickets: page.map(({ brief, basis, ...t }) => ({ ...t, lacks: contractGaps(contractOf(basis, brief)) })), next })
}

export async function readTicket(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('read_ticket needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  if (isMember(who)) {
    const refusal = memberTicketRefusal(memberScopeOf(who), { lane: t.lane, lanes: t.lanes, basis: t.basis })
    if (refusal) return bad(refusal)
  }
  const contract = contractOf(t.basis, t.brief)
  const links = await neighbours(`ticket:${t.id}`, { direction: 'both', limit: 40 }).catch(() => [])
  return ok({ board: 'council', corrections: correctionsOf(t.basis), ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes,
    claimedBy: t.claimedBy, attempts: t.attempts, createdAt: t.createdAt, doneAt: t.doneAt, brief: t.brief, result: t.result,
    basis: t.basis }, contract, lacks: contractGaps(contract), line: contractLine(contract), links })
}

export async function claudeContextTool(args: Record<string, unknown>, who: unknown): Promise<ToolResult> {
  const { claudeContext } = await import('@/lib/work/claude-context')
  const by = typeof args.by === 'string' && args.by.trim() ? args.by.trim().slice(0, 80) : byOf(args) ?? 'claude'
  void who
  const r = await claudeContext(db, args, {
    answers: ids => readAnswers(ids),
    neighbours: (node, o) => neighbours(node, { direction: 'both', limit: o.limit }),
    frontier: (goal, limit) => goalFrontier(goal, limit),
    records: async (query, kind, limit) => (await findDocsPage('council', 'records', { query, kind, limit })).hits as never,
    canon: async name => canonBlock(name),
  }, by)
  return 'error' in r ? bad(String(r.error)) : ok(r)
}

export async function ticketCheck(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('ticket_check needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  if (isMember(who)) {
    const refusal = memberTicketRefusal(memberScopeOf(who), { lane: t.lane, lanes: t.lanes, basis: t.basis })
    if (refusal) return bad(refusal)
  }
  const contract = contractOf(t.basis, t.brief)
  return ok({ board: 'council', ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes },
    contract, lacks: contractGaps(contract), line: contractLine(contract) })
}

export async function steerTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.lane !== 'string') return bad('steer_ticket needs id and lane')
  const r = await steerTicket(db, args.id, args.lane, 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes }, ...('split' in r && r.split ? { split: r.split } : {}), ...('quests' in r && r.quests ? { quests: r.quests } : {}), ...('bounce' in r && r.bounce ? { bounce: r.bounce } : {}) })
}

export async function amendTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('amend_ticket needs id')
  const { id, reason, by, authority, ...amendment } = args
  const r = await amendTicket(db, id.trim(), amendment, typeof by === 'string' && by.trim() ? by.trim() : 'mcp', typeof reason === 'string' ? reason : '',
    new Date(), { authority, postedAs: authorStamp(who, byOf(args)) })
  if (!r.ok) return r.remedy ? { content: [text({ error: r.error, ...r.remedy })], isError: true } : bad(r.error)
  return ok({ board: 'council', ...(r.alignment ? { alignment: r.alignment } : {}), changed: r.changed, fields: r.fields, ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes },
    contract: r.contract, lacks: r.lacks, line: r.line, amendments: r.amendments })
}
