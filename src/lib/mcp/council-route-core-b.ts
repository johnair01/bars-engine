import { compostLivingArchitecture1A } from '@/lib/board/foundry-visual-compost'
import { signatureFor } from '@/lib/work/worker'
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
import { actorOf, buildMoveLog, moveKey, MOVES, readLedger, recordArgs, resolveReceiptRefs, withParentFrame, type LedgerDb } from '@/lib/board/move-log'
import { checkMove, frameOf, lateMoves, type LateMove, nextMove, parseMoveRecord, SIMULATED_OPEN_UP, withReceipt } from '@/lib/board/move-rules'
import { receiptDocs, rollGate, rollOpenUp, rollView, storedReceiptIds, withServerRolls } from '@/lib/board/ea-roll'
import { STALE_LIST_RECOVERY, unstaleMoveArgs, withStaleHint } from '@/lib/mcp/move-bar-tools'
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
  // A chat that read the tool list before a move-rule change sends a field it does not know as text (move-bar-tools.ts).
  // The server's version names its tool list, so a refusal can say which list is current.
  const version = (await import('@/lib/mcp/tool-catalog')).serverVersion()
  const stale = unstaleMoveArgs(input, version)
  if (!stale.ok) return bad(stale.error)
  const result = await logMoveRead(stale.args, who)
  const first = result.content[0]
  const textOut = first && first.type === 'text' ? first.text : ''
  if (result.isError) return bad(withStaleHint(textOut, version, Object.keys(input)))
  if (!stale.readAsJson.length) return result
  let answer: Record<string, unknown>
  try { answer = JSON.parse(textOut) as Record<string, unknown> } catch { return result }
  return ok({ ...answer, staleToolList: { readAsJson: stale.readAsJson, serverVersion: version, recovery: STALE_LIST_RECOVERY } })
}

async function logMoveRead(input: Record<string, unknown>, who: Principal): Promise<ToolResult> {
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
  const actor = await actorOf(who, args.agent, creatorTypeOf)
  // Who gave each answer is filled in, and the ids the receipt names are looked up, before the record is checked or built.
  const refs = parsed.ok ? await resolveReceiptRefs(db as unknown as Parameters<typeof resolveReceiptRefs>[0], withReceipt(parsed.record, { actor })) : null
  if (parsed.ok && refs) parsed.record = refs.record
  const built = buildMoveLog({ ticket: args.ticket, move: args.move, result: args.result, agent: args.agent,
    pendingAward: args.pendingAward, bar: args.bar, record: parsed.ok ? parsed.record : undefined, receipts: receiptIds, at: new Date().toISOString() })
  if (!built.ok) return bad(`log_move: ${built.errors.join('; ')}`)
  if (!parsed.ok) return bad(`log_move refused: ${parsed.reasons.join('; ')}`)
  const t = await db.workTicket.findUnique({ where: { id: built.ticket }, select: { id: true } })
  if (!t) return bad(`log_move: ${built.ticket} is not a ticket the store holds`)

  // Who answers for the move, what carried it and who called him, from the live claim (src/lib/work/worker.ts).
  const provenance = built.data.provenance as Record<string, unknown>
  const signature = typeof provenance.agentPlayerId === 'string' ? await signatureFor(db, built.ticket, provenance.agentPlayerId, new Date()) : null
  if (signature) Object.assign(provenance, signature)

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
    const verdict = checkMove(ledger, record, { actor })
    const reasons = [...(verdict.ok ? [] : verdict.reasons), ...(refs?.errors ?? [])]
    if (reasons.length) return bad(`log_move refused, nothing written: ${reasons.join('; ')}. next_move says: ${JSON.stringify(nextMove(ledger, frameOf(record)))}`)
    if (record !== parsed.record) Object.assign(built.data.provenance as Record<string, unknown>, { record })
    // A Wake Up or Open Up written after the building began says so on this record and in the answer; it is never refused.
    late = lateMoves([...ledger, { ...record, loggedAt: String((built.data.provenance as { at?: unknown }).at) }], frameOf(record))
    if (late.length) Object.assign(built.data.provenance as Record<string, unknown>, { late })
  }
  const answer = { board: 'council', docId: built.docId, move: built.move, ticket: built.ticket, already, path: built.data.path, ...barInfo, ...(signature ?? {}), ...(late.length ? { late } : {}),
    ...(parsed.record.simulated ? { simulated: SIMULATED_OPEN_UP } : {}) }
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
  // Every move asks him what he felt, on its own card. A Show Up that is live ends the loop, so it asks through the loop's
  // closing read; one that is only built or tested asks as any other move does.
  const { askClosingRead, askMoveCharge } = await import('@/lib/board/closing-read-db')
  const about = { docId: answer.docId, move: answer.move }
  const live = parsed.record.reached === 'ripened' || parsed.record.reached === 'picked'
  const closingRead = result.refused.length ? null : answer.move === 'showUp' && live
    ? await askClosingRead(db, answer.ticket, String(args.result ?? ''), source, undefined, about)
    : await askMoveCharge(db, answer.ticket, about, String(args.result ?? ''), source)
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

export async function farmWorldTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const playerId = typeof args.playerId === 'string' ? args.playerId.trim() : ''
  if (!playerId) return bad(`${name} needs playerId`)
  // The farm lives in bars-engine's Between tables; load them only when a farm tool is called.
  const { ensureHome } = await import('@/lib/between/store')
  const { loadWorld, agentChange, agentAfter, agentRevert } = await import('@/lib/between/farm-world-store')
  const { home } = await ensureHome(playerId).catch(() => ({ home: null }))
  if (!home) return bad(`no homeroom for player ${playerId}`)
  const now = new Date().toISOString()
  const lane = typeof args.lane === 'string' ? args.lane : 'agent'
  if (name === 'farm_world_change') {
    const r = await agentChange(db, home.id, playerId, args, now)
    if (r.tier === 'data') return ok({ tier: 'data', applied: true, ...(r.parcel !== undefined ? { parcel: r.parcel, note: 'A sealed parcel is on the player\'s shelf at the next load. They open it, then plant it.' } : { change: r.change, note: 'It shows on the player\'s next load.' }) })
    if (r.tier === 'rule') return ok({ tier: 'rule', applied: false, notYet: r.notYet, why: r.why,
      next: 'This is a rule-level change. It is kept on the farm as a not-yet. Bring it to Wendell as one board row.' })
    return bad(r.why)
  }
  const id = typeof args.changeId === 'string' ? args.changeId : ''
  if (id && args.revert === true) { const r = await agentRevert(db, home.id, playerId, id, lane, now); return r.ok ? ok({ reverted: id }) : bad(r.why ?? 'not reverted') }
  if (id && args.after !== undefined) { const r = await agentAfter(db, home.id, playerId, id, args.after, now); return r.ok ? ok({ afterAttached: id }) : bad(r.why ?? 'not attached') }
  return ok(await loadWorld(db, home.id, playerId))
}

/** The interactive lanes' tools: chatgpt_*, claude_team_* and gemini_*, each read against its own lane's allowlist. */
export async function chatgptTool(name: string, args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const L = await import('@/lib/work/chatgpt-lane')
  if (name === 'lane_availability') return ok({ board: 'council', ...(await L.laneAvailability(db)) })
  const lane = L.laneOfTool(name)
  if (!lane) return bad(`unknown tool: ${name}`)
  const verb = name.slice(L.LANE_SPECS[lane].toolPrefix.length)
  const fence = {
    lane, ticketId: String(args.ticketId ?? ''), claimId: String(args.claimId ?? ''),
    fencingToken: typeof args.fencingToken === 'number' ? args.fencingToken : Number.NaN, who,
  }
  const r = await (async () => {
    if (verb === 'claim') return L.claimChatgptWork(db, { lane, who, ticketId: typeof args.ticketId === 'string' ? args.ticketId : undefined,
      by: typeof args.by === 'string' ? args.by : undefined })
    if (verb === 'checkpoint') return L.checkpointChatgptWork(db, { ...fence, summary: String(args.summary ?? ''),
      revision: typeof args.revision === 'string' ? args.revision : undefined,
      next: typeof args.next === 'string' ? args.next : undefined, private: args.private === true })
    if (verb === 'context') return L.inheritChatgptContext(db, { lane, who, ticketId: String(args.ticketId ?? '') })
    if (verb === 'renew') return L.renewChatgptWork(db, fence)
    if (verb === 'release') return L.releaseChatgptWork(db, { ...fence, reason: typeof args.reason === 'string' ? args.reason : undefined })
    if (verb === 'complete') return L.completeChatgptWork(db, { ...fence,
      evidence: (args.evidence && typeof args.evidence === 'object' ? args.evidence : {}) as {
        revision?: string; summary?: string; url?: string; commands?: { command: string; exit: number }[]; pictures?: string[]; inheritance?: never } })
    return null
  })()
  if (!r) return bad(`unknown tool: ${name}`)
  return r.ok ? ok({ board: 'council', ...r }) : bad(r.error)
}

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

export async function facesLens(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const l = await faceLens(s.strand)
  if (!l.faces.length)
    return bad(l.notes[0] ?? `${s.strand}: no face lens could be read from council/faces.yaml`)
  return ok(l)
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
    return r.ok ? ok({ board: 'council', ticket: { id: r.id, lane: r.lane, state: r.state }, ...(r.build ? { build: r.build } : {}) })
      : r.remedy ? { content: [text({ error: r.error, ...r.remedy })], isError: true } : bad(r.error)
  } catch (e) { return bad(errText(e)) }
}

export async function putLiveFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (files.length === 0) return bad('put_live_files needs files: [{path, text} or {path, base64}]')
  const by = byOf(args)
  const { ticketLock } = await import('@/lib/live/ticket-lock')
  const lock = await ticketLock('put_live_files',
    files.map((raw) => { const p = ((raw ?? {}) as Record<string, unknown>).path; return typeof p === 'string' ? p.trim() : '' }),
    args.ticket, (id) => db.workTicket.findUnique({ where: { id }, select: { id: true, state: true } }))
  if (!lock.ok) return bad(lock.error)
  // The inheritance gate (inheritance-boundary.ts): a governed game's canonical files publish only when the knowledge
  // they must inherit is retrieved, bound into these bytes and shown running. Candidate paths stay exploratory.
  const { gatePublication } = await import('@/lib/work/inheritance-boundary')
  const gate = await gatePublication(files.map((raw) => {
    const f = (raw ?? {}) as Record<string, unknown>
    return { path: typeof f.path === 'string' ? f.path.trim() : '', ...(typeof f.text === 'string' ? { text: f.text } : {}) }
  }), args.inheritance as never)
  if (!gate.ok) return bad(gate.error)
  // The voice gate (live/copy-gate.ts, voice-gate-coverage-1): a page whose player copy hits the scan is refused whole.
  const { copyGate } = await import('@/lib/live/copy-gate')
  const voice = copyGate(files.map((raw) => {
    const f = (raw ?? {}) as Record<string, unknown>
    return { path: typeof f.path === 'string' ? f.path.trim() : '', ...(typeof f.text === 'string' ? { text: f.text } : {}) }
  }))
  if (voice) return bad(voice)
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

export async function putKitFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (files.length === 0) return bad('put_kit_files needs files: [{path, text} or {path, base64}]')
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

