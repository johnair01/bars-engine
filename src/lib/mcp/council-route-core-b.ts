import { markMoveLogged } from '@/lib/work/progress'
import { compostLivingArchitecture1A } from '@/lib/board/foundry-visual-compost'
import { signatureByName, UNSIGNED_MOVE } from '@/lib/work/worker'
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
import { witnessPickedMove } from '@/lib/fruit/move-source'
import { verifyCommonsPickedSource } from '@/lib/fruit/commons-picked-source'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'
import { COMMONS_SEED_ID } from '@/lib/cultivation/chat/native-bar'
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
import { contractGaps, contractOf, ticketLine } from '@/lib/work/contract'
import { readOntologyRecord } from '@/lib/board/ontology-records'
import { authorStamp, chatVia } from '@/lib/board/author'
import { workLaneGrant } from '@/lib/work/chatgpt-lane'
import { afterBoardSave, checkChatAnswer } from '@/lib/board/chat-answer'
import { actorOf, buildMoveLog, moveKey, MOVES, readLedger, recordArgs, resolveReceiptRefs, withParentFrame, type LedgerDb } from '@/lib/board/move-log'
import { checkMove, frameOf, isAgentInterview, lateMoves, type LateMove, nextMove, parseMoveRecord, InterviewSchema, SIMULATED_OPEN_UP, withReceipt } from '@/lib/board/move-rules'
import { verifyRetainedInterview, verifyNamedInterviewScope } from '@/lib/mcp/interview-acceptance'
import { resolveNamedWorkActor } from '@/lib/work/loop'
import { receiptDocs, rollGate, rollOpenUp, rollView, storedReceiptIds, withServerRolls } from '@/lib/board/ea-roll'
import { unstaleMoveArgs, withStaleHint } from '@/lib/mcp/move-bar-tools'
import { staleNote } from '@/lib/mcp/stale-args'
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
  return ok({ ...answer, staleToolList: staleNote(stale.readAsJson, version) })
}

async function logMoveRead(input: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (input.interview !== undefined) {
    if (moveKey(input.move) !== 'openUp' || input.roll !== undefined || input.rolls !== undefined
        || input.unpacking !== undefined || input.proposedVibeulons !== undefined || input.pendingAward !== undefined)
      return bad('log_move: interview is a separate Open Up practice; no rolls, unpacking or awards')
    const witness = InterviewSchema.safeParse(input.interview)
    if (!witness.success) return bad('log_move: invalid interview witness')
    if (isAgentInterview(witness.data)) {
      const selected = witness.data
      const ticket = typeof input.ticket === 'string' ? input.ticket.trim().replace(/^ticket:/, '') : ''
      const frame = typeof input.frame === 'string' ? input.frame : 'root'
      const auth = input.workSession as {sessionKey?: unknown;claimId?: unknown;fencingToken?: unknown} | undefined
      if (!auth || typeof auth.sessionKey !== 'string' || typeof auth.claimId !== 'string' || typeof auth.fencingToken !== 'number')
        return bad('log_move: named agent requires its existing authenticated work session')
      const got = await readKitFile(selected.statePath)
      if (!got || got.entry.sha !== selected.stateSha || got.entry.size > 1_000_000)
        return bad('log_move: exact retained interview state is missing, changed or too large')
      const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
      const binding = await latestDoc('council','records',selected.sourceRecord)
      return db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'interview-openup:' + ticket + ':' + frame}, 0))`
        const claimInput = {ticket,who,sessionKey:auth.sessionKey as string,claimId:auth.claimId as string,fencingToken:auth.fencingToken as number}
        const preflight = await resolveNamedWorkActor(tx,claimInput)
        if (!preflight.ok) return bad('log_move: ' + preflight.reason)
        // Hold the existing ticket/claim fence while the move and provenance land.
        await tx.$queryRaw`SELECT id FROM work_tickets WHERE id = ${ticket} FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM work_loop_claims WHERE id = ${claimInput.claimId} FOR UPDATE`
        const actor = await resolveNamedWorkActor(tx,claimInput)
        if (!actor.ok) return bad('log_move: ' + actor.reason)
        const error = verifyNamedInterviewScope({...selected,ticket,frame},bytes,binding,actor)
        if (error) return bad('log_move: ' + error)
        // Never put the private session key on a BoardSave. Only actor/claim provenance.
        return logMoveChecked({...input,agent:actor.workerName},who,[],true,tx as unknown as typeof db,actor)
      }, {timeout:30000}).catch(() => bad('log_move: named Open Up transaction failed; no move was committed'))
    }
    if (!isOwnerSignIn(who)) return bad(ownerRefusal('interview acceptance', who))
    const assent = chatRuling({ artifactShown: witness.data.artifactShown, quotedAuthority: witness.data.assent }, who)
    if ('error' in assent) return bad(assent.error)
    const ticket = typeof input.ticket === 'string' ? input.ticket.trim().replace(/^ticket:/, '') : ''
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(ticket)) return bad('log_move: interview needs its ticket')
    const error = await verifyRetainedInterview(witness.data, ticket, { latestDoc, readKitFile })
    if (error) return bad(`log_move: ${error}`)
    // The existing owner chat ruling is the authorization; a research record alone is not a human answer.
    // Lock the frame so same-session replay and conflicting writes cannot race each other on this receiver.
    const frame = typeof input.frame === 'string' ? input.frame : 'root'
    return db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'interview-openup:' + ticket + ':' + frame}, 0))`
      return logMoveChecked(input, who, [], true, tx as unknown as typeof db)
    })
  }

  // The carried Commons seed's picked move and trusted witness land together.
  const seedId = typeof input.bar === 'string' ? input.bar.trim().replace(/^bar:/, '') : ''
  const picked = moveKey(input.move) === 'showUp' && input.reached === 'picked'
  const ordinary = picked && ordinarySourceId('bar-native-' + seedId) === seedId
    ? await db.customBar.findUnique({ where: { id: seedId }, select: { moveType: true } }) : null
  if (picked && (COMMONS_SEED_ID.test(seedId) || (ordinary && ordinary.moveType !== 'showUp'))) {
    if (input.roll !== undefined || input.rolls !== undefined) return bad('log_move: rolls belong to Open Up')
    try {
      return await db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'commons-picked:' + seedId}, 0))`
        return logMoveChecked(input, who, [], false, tx as unknown as typeof db)
      }, { timeout: 30000 })
    } catch {
      return bad('log_move: native seed pick and fruit witness did not land together; no pick was written')
    }
  }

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

async function logMoveChecked(args: Record<string, unknown>, who: Principal, receiptIds: string[] = [], interviewVerified = false, store: typeof db = db, agentScope?: {actorPlayerId: string; workerName: string; claimId: string}): Promise<ToolResult> {
  // NPG-15: the move record (what this move carries) is checked against the ticket's ledger before anything is written.
  const parsed = parseMoveRecord(recordArgs(args.move, args))
  const actor = await actorOf(who, args.agent, creatorTypeOf)
  // Who gave each answer is filled in, and the ids the receipt names are looked up, before the record is checked or built.
  const refs = parsed.ok ? await resolveReceiptRefs(db as unknown as Parameters<typeof resolveReceiptRefs>[0], withReceipt(parsed.record, { actor })) : null
  if (parsed.ok && refs) parsed.record = refs.record
  const built = buildMoveLog({ ticket: args.ticket, move: args.move, result: args.result, agent: args.agent, agentPlayerId: agentScope?.actorPlayerId,
    pendingAward: args.pendingAward, bar: args.bar, record: parsed.ok ? parsed.record : undefined, receipts: receiptIds, at: new Date().toISOString() })
  if (!built.ok) return bad(`log_move: ${built.errors.join('; ')}`)
  if (!parsed.ok) return bad(`log_move refused: ${parsed.reasons.join('; ')}`)
  if (parsed.record.interview && !interviewVerified) return bad('log_move: interview not verified by receiver')
  const t = await store.workTicket.findUnique({ where: { id: built.ticket }, select: { id: true } })
  if (!t) return bad(`log_move: ${built.ticket} is not a ticket the store holds`)

  // Who answers for the move, what carried it and who called him, from the live claim (src/lib/work/worker.ts).
  const provenance = built.data.provenance as Record<string, unknown>
  const signature = await signatureByName(store, built.ticket, args.agent,
    typeof provenance.agentPlayerId === 'string' ? provenance.agentPlayerId : undefined, new Date())
  // The named-worker gate: an agent's move that no named worker's live claim answers for is not written (record
  // named-worker-gate-ouroboros-openup-001). A person playing his own moves, as in native cultivation play, is not an agent.
  if (actor === 'agent' && !signature && !agentScope) return bad(`log_move refused, nothing written: ${UNSIGNED_MOVE}`)
  if (signature) Object.assign(provenance, signature)
  if (agentScope) Object.assign(provenance, { namedClaimId: agentScope.claimId })

  let barEdge: ReturnType<typeof barMintedEdge> | null = null
  let barOwnerId: string | null = null
  let barIsShowUp = false
  let barIsOrdinarySeed = false
  let barTitle = ''
  if (built.bar) {
    const bar = await store.customBar.findUnique({ where: { id: built.bar }, select: { id: true, creatorId: true, moveType: true, title: true } })
    if (!bar) return bad(`log_move: ${built.bar} is not a BAR the store holds`)
    barOwnerId = bar.creatorId
    barIsShowUp = bar.moveType === 'showUp'
    barIsOrdinarySeed = ordinarySourceId('bar-native-' + built.bar) === built.bar && !barIsShowUp
    barTitle = bar.title ?? ''
    const vib = await store.vibulon.findFirst({ where: { originSource: COLORLESS_ORIGIN_SOURCE, originId: built.bar },
      orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } })
    if (vib) barEdge = barMintedEdge(built.bar, vib.id)
  }
  const barInfo = built.bar ? { bar: built.bar, ...(barEdge?.to ? { vibeulon: barEdge.to.slice('vibeulon:'.length) } : {}) } : {}
  const prior = await store.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true, saveId: true } })
  const carriedSeedPick = built.move === 'showUp' && parsed.record.reached === 'picked' && !!built.bar && (COMMONS_SEED_ID.test(built.bar) || barIsOrdinarySeed)
  let commonsOwner: string | null = null
  const already = !!prior
  if (prior && parsed.record.interview) {
    const saved = await store.boardSave.findUnique({ where: { id: prior.saveId }, select: { data: true } })
    const provenance = (saved?.data as { provenance?: { record?: { interview?: unknown }; bar?: string } } | null)?.provenance
    const existing = InterviewSchema.safeParse(provenance?.record?.interview)
    if (!existing.success || JSON.stringify(existing.data) !== JSON.stringify(parsed.record.interview)
        || (provenance?.bar ?? null) !== built.bar)
      return bad('log_move: conflicting interview replay')
  }
  if (already && carriedSeedPick) {
    const existing = await store.fruitMoveWitness.findUnique({ where: { moveRecordId: built.docId } })
    if (!existing || existing.sourceBarId !== built.bar || who.via !== 'oauth' || existing.ownerPlayerId !== who.playerId)
      return bad('log_move: an existing seed pick lacks an owned trusted witness; no witness is reconstructed from a BoardSave')
    return ok({ board: 'council', docId: built.docId, move: built.move, ticket: built.ticket, already: true, dry: true, fruitSource: existing.moveRecordId })
  }
  let late: LateMove[] = []
  // The same record logged twice is the same record; anything new is checked against the ledger, dry or live.
  if (!already) {
    const ledger = await readLedger(store as unknown as LedgerDb, built.ticket)
    const record = await withParentFrame(ledger, parsed.record, parentIdOf)
    const verdict = checkMove(ledger, record, { actor, interviewVerified })
    const reasons = [...(verdict.ok ? [] : verdict.reasons), ...(refs?.errors ?? [])]
    if (reasons.length) return bad(`log_move refused, nothing written: ${reasons.join('; ')}. next_move says: ${JSON.stringify(nextMove(ledger, frameOf(record)))}`)
    if (carriedSeedPick && built.bar) {
      if (barIsOrdinarySeed && await store.fruitMoveWitness.findFirst({ where: { sourceBarId: built.bar } }))
        return bad('log_move: this original harvest already has a native picked witness')
      const admission = await verifyCommonsPickedSource(store, { sourceBarId: built.bar,
        actorPlayerId: who.via === 'oauth' ? who.playerId : null, ticketId: built.ticket, record, ledger })
      if (!admission.ok) return bad('log_move: ' + admission.reason)
      commonsOwner = admission.ownerPlayerId
    }
    if (record !== parsed.record) Object.assign(built.data.provenance as Record<string, unknown>, { record })
    // A Wake Up or Open Up written after the building began says so on this record and in the answer; it is never refused.
    late = lateMoves([...ledger, { ...record, loggedAt: String((built.data.provenance as { at?: unknown }).at) }], frameOf(record))
    if (late.length) Object.assign(built.data.provenance as Record<string, unknown>, { late })
  }
  const answer = { board: 'council', docId: built.docId, move: built.move, ticket: built.ticket, already, path: built.data.path, ...barInfo, ...(signature ?? {}), ...(late.length ? { late } : {}),
    ...(parsed.record.simulated ? { simulated: SIMULATED_OPEN_UP } : {}) }
  if (args.dry !== false || already) return ok({ ...answer, dry: true, ...(already ? { note: 'This move is already logged.' } : {}) })
  const source = authorStamp(who, byOf(args))
  // Seed craft is part of Open Up, and the seed is placed before the move is written, so a move never reads as done while
  // its seed has nowhere to go. It goes to the worker whose claim signed the move, and a full satchel rests it in the
  // campaign seed library (placeOpenUpSeed in src/lib/between/farm-world.ts). Placing it twice changes nothing.
  let seed: Record<string, unknown> | undefined
  if (built.move === 'openUp' && built.bar && barOwnerId) {
    const worker = agentScope?.actorPlayerId ?? (signature ? await agentPlayerIdOf(store, args.agent) : null)
    const campaign = parsed.record.plot?.campaign ?? null
    try { seed = await openUpSeed(store, { worker, owner: barOwnerId, bar: built.bar, label: barTitle, campaign, ticket: built.ticket, source }) }
    catch (e) { return bad(`log_move refused, nothing written: the Open Up's seed has no place: ${e instanceof Error ? e.message : String(e)}`) }
  }
  const writes: SessionDoc[] = [{ collection: 'records', docId: built.docId, mode: 'set', data: built.data }]
  const result = await sessionWrite(store, writes, false, undefined, undefined, source)
  const edgeErrors: string[] = await edgesAfterWrite(store, writes, result.written, source).catch((): string[] => [])
  if (barEdge) {
    try { await writeEdges(store, [barEdge], source) }
    catch (e) { edgeErrors.push(`${barEdge.from} ${barEdge.kind} ${barEdge.to}: edge not written (${e instanceof Error ? e.message : String(e)})`) }
  }
  const head = await store.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true } })
  if (agentScope && (!head || result.refused.length)) throw new Error('named Open Up move not read back')
  // The claim that logged this move did its round, so it does not count toward the three-claim stop (src/lib/work/progress.ts).
  if (head && !result.refused.length) {
    try { await markMoveLogged(store, built.ticket, built.move) }
    catch (e) { edgeErrors.push(`the move is logged, but the ticket was not marked as worked: ${e instanceof Error ? e.message : String(e)}`) }
  }
  let fruitSource: string | undefined
  if (carriedSeedPick && commonsOwner && built.bar) {
    if (!head || result.refused.length) throw new Error('The seed move was not read back.')
    const witness = await witnessPickedMove(store, { moveRecordId: built.docId,
      expectedData: built.data as Record<string, unknown>, ticketId: built.ticket,
      sourceBarId: built.bar, ownerPlayerId: commonsOwner })
    if (!witness.ok) throw new Error(witness.reason)
    fruitSource = witness.id
  } else if (head && !result.refused.length && built.move === 'showUp' && parsed.record.reached === 'picked' && built.bar && barOwnerId && barIsShowUp) {
    try {
      const witness = await witnessPickedMove(store, { moveRecordId: built.docId,
        expectedData: built.data as Record<string, unknown>, ticketId: built.ticket,
        sourceBarId: built.bar, ownerPlayerId: barOwnerId })
      if (witness.ok) fruitSource = witness.id
      else edgeErrors.push(`fruit source witness held: ${witness.reason}`)
    } catch (error) {
      edgeErrors.push(`fruit source witness not written: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  // Every move asks him what he felt, on its own card. A Show Up that is live ends the loop, so it asks through the loop's
  // closing read; one that is only built or tested asks as any other move does.
  const { askClosingRead, askMoveCharge } = await import('@/lib/board/closing-read-db')
  const about = { docId: answer.docId, move: answer.move }
  const live = parsed.record.reached === 'ripened' || parsed.record.reached === 'picked'
  const closingRead = result.refused.length ? null : answer.move === 'showUp' && live
    ? await askClosingRead(store, answer.ticket, String(args.result ?? ''), source, undefined, about)
    : await askMoveCharge(store, answer.ticket, about, String(args.result ?? ''), source)
  return ok({ ...answer, dry: false, ...result, readBack: !!head, postedAs: source, ...(closingRead ? { closingRead } : {}), ...(barEdge ? { barEdge } : {}), ...(fruitSource ? { fruitSource } : {}), ...(seed ? { seed } : {}), ...(edgeErrors.length ? { edgeErrors } : {}) })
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
    basis: t.basis }, contract, lacks: contractGaps(contract), line: ticketLine(t, contract), links })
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
    contract, lacks: contractGaps(contract), line: ticketLine(t, contract) })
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

/** The player a named worker plays as, from its name: the same lookup signatureByName makes (src/lib/work/worker.ts). */
async function agentPlayerIdOf(store: typeof db, agent: unknown): Promise<string | null> {
  if (typeof agent !== 'string' || !agent.trim()) return null
  const { normalizeAgentName } = await import('@/lib/mcp/agent-name')
  const p = await store.player.findUnique({ where: { contactType_contactValue: { contactType: 'agent', contactValue: normalizeAgentName(agent) } }, select: { id: true } })
  return p?.id ?? null
}

/**
 * Put an Open Up's seed where the ladder says and say where it sits: the signing worker's satchel, or, when that is full,
 * the campaign seed library (record seed-library-<BAR>), naming any seed of the same campaign to braid it with.
 */
export async function openUpSeed(store: typeof db, input: { worker: string | null; owner: string; bar: string; label: string; campaign: string | null; ticket: string; source: string }): Promise<Record<string, unknown>> {
  const { ensureHome } = await import('@/lib/between/store')
  const { loadSeeds } = await import('@/lib/between/farm-world-store')
  const { grantSeed } = await import('@/lib/between/homestead-satchel')
  const { placeOpenUpSeed } = await import('@/lib/between/farm-world')
  const label = input.label.trim() || 'Open Up seed'
  const homeOf = async (player: string) => {
    const { home } = await ensureHome(player)
    if (!home) throw new Error(`no homeroom for player ${player}`)
    return home.id
  }
  const placed = await placeOpenUpSeed({
    stow: async owner => grantSeed(fn => db.$transaction(tx => fn(tx)), await homeOf(owner), owner, { captureId: input.bar, label }, new Date().toISOString()),
    held: async owner => loadSeeds(db, await homeOf(owner), owner),
    // Kin: a held seed whose Open Up tilled the same campaign (plot.campaign on its move record).
    kinOf: async (captureIds, campaign) => (await store.$queryRaw<{ bar: string }[]>`
      SELECT DISTINCT data->'provenance'->>'bar' AS bar FROM board_saves
      WHERE board = 'council' AND collection = 'records' AND doc_id LIKE 'move-%-openup-%'
        AND data->'provenance'->>'bar' = ANY(${captureIds})
        AND data->'provenance'->'record'->'plot'->>'campaign' = ${campaign}`).map(r => r.bar).filter(Boolean),
    rest: async entry => {
      const docId = `seed-library-${entry.bar}`
      const body = [`# Resting seed: ${label}`, '',
        `The Open Up on ticket ${entry.ticket} made this seed from BAR ${entry.bar}. The satchel of ${entry.owner} was full, so it rests here`,
        `in the campaign seed library${entry.campaign ? ` for ${entry.campaign}` : ''}.`, '',
        `A worker in the campaign draws it with farm_world_change kind seed, captureId ${entry.bar}, into its own satchel.`,
        entry.kin.length ? `Kin in the full satchel, to braid with: ${entry.kin.map(k => `seed-${k}`).join(', ')}.` : ''].join('\n').trim() + '\n'
      const r = await sessionWrite(store, [{ collection: 'records', docId, mode: 'set', data: {
        kind: 'research', status: 'resting', title: `Resting seed: ${label}`, path: `council/seed-library/${docId}.md`, body,
        tags: ['seed', 'seed library', 'resting'],
        links: [{ to: `bar:${entry.bar}`, kind: 'cites' }, { to: `ticket:${entry.ticket}`, kind: 'cites' },
          ...(entry.campaign && /^(ticket|record|goal|bar):/.test(entry.campaign) ? [{ to: entry.campaign, kind: 'serves' }] : [])],
        provenance: { source: 'log_move seed ladder', bar: entry.bar, ticket: entry.ticket, owner: entry.owner, campaign: entry.campaign, kin: entry.kin, restedAt: new Date().toISOString() },
      } }], false, undefined, undefined, input.source)
      if (r.refused.length) throw new Error(`the seed library refused the seed: ${JSON.stringify(r.refused[0])}`)
      return docId
    },
  }, { worker: input.worker, owner: input.owner, bar: input.bar, label, campaign: input.campaign, ticket: input.ticket })
  return { bar: input.bar, ...placed, ...(placed.where === 'satchel' || placed.where === 'plot' ? { id: placed.seedId, label } : {}) }
}

/** True when the call carries a live work claim whose named worker plays as this player. */
async function workerPlaysAs(args: Record<string, unknown>, who: Principal, playerId: string): Promise<boolean> {
  const ws = args.workSession as { sessionKey?: unknown; claimId?: unknown; fencingToken?: unknown } | undefined
  const ticket = typeof args.ticket === 'string' ? args.ticket.trim().replace(/^ticket:/, '') : ''
  if (!ws || typeof ws.sessionKey !== 'string' || typeof ws.claimId !== 'string' || typeof ws.fencingToken !== 'number' || !ticket) return false
  const { resolveNamedWorkActor } = await import('@/lib/work/loop')
  const r = await resolveNamedWorkActor(db, { sessionKey: ws.sessionKey, claimId: ws.claimId, fencingToken: ws.fencingToken, ticket, who: who as never })
  return r.ok && r.actorPlayerId === playerId
}

/** True when the Board owner's admin grant acts for a character or a test player, who live in the game. */
export async function adminActsAs(who: Principal, playerId: string): Promise<boolean> {
  const { ownerActsAs } = await import('@/lib/mcp/test-player-checkout')
  return ownerActsAs(who, playerId, id => db.player.findUnique({ where: { id }, select: { creatorType: true, contactType: true, contactValue: true } }))
}

export async function farmWorldTool(name: string, args: Record<string, unknown>, who?: Principal): Promise<ToolResult> {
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
    // A real person plants only by their own sign-in. Characters and test players live in the game, so the owner's admin grant acts as them.
    if (args.kind === 'plant') {
      // A named worker's live claim is its own sign-in for its own satchel, so it plants there as the player would.
      if (!who || who.via !== 'oauth' || (who.playerId !== playerId && !(await workerPlaysAs(args, who, playerId)) && !(await adminActsAs(who, playerId))))
        return bad('farm_world_change: a real player plants from their own satchel, signed in as themselves. A character or test player also plants through its live work claim (workSession and ticket) or the admin account')
      const seedId = typeof args.seedId === 'string' ? args.seedId.trim() : ''
      if (!seedId || (args.slot !== undefined && !Number.isInteger(args.slot))) return bad('farm_world_change: plant needs seedId, and slot is a bed number or left out for the nearest free bed')
      const { seedBarIds } = await import('@/lib/between/homestead-satchel')
      const { walkAndPlant } = await import('@/lib/homestead/walk-and-plant')
      const held = await db.customBar.findFirst({ where: { id: { in: seedBarIds(playerId, seedId) }, creatorId: playerId }, select: { id: true } })
      if (!held) return bad('That seed is not in this player\'s Homestead satchel. Send it with kind seed first.')
      const p = await walkAndPlant(db, playerId, held.id, args.slot as number | undefined)
      if (!p.ok) return bad(p.why)
      return ok({ tier: 'data', applied: p.changed, where: 'plot', slot: p.slot, bar: held.id, steps: p.steps,
        note: p.changed ? 'They walked to the bed in their Homestead and planted it.' : 'It is already growing in that bed.' })
    }
    // The sickle: walk to a marked weed and cut it, once a Clean Up has shown its cause is gone.
    if (args.kind === 'clear') {
      if (!who || who.via !== 'oauth' || (who.playerId !== playerId && !(await workerPlaysAs(args, who, playerId)) && !(await adminActsAs(who, playerId))))
        return bad('farm_world_change: a real player clears their own weeds, signed in as themselves')
      const { walkAndCut } = await import('@/lib/homestead/marked-weeds')
      const c = await walkAndCut(db, playerId, String(args.captureId ?? '').replace(/^record:/, ''), typeof args.text === 'string' ? args.text : '')
      return c.ok ? ok({ tier: 'data', applied: c.changed, slot: c.slot, steps: c.steps, compost: c.compost, note: c.note }) : bad(c.why)
    }
    // A seed goes straight in the satchel; no parcel is sent (Wendell, 2026-12-30: "These seeds would go in satchels").
    if (args.kind === 'seed' || args.kind === 'sign') {
      const { grantSeed } = await import('@/lib/between/homestead-satchel')
      const s = await grantSeed(fn => db.$transaction(tx => fn(tx)), home.id, playerId, { captureId: args.captureId, label: args.text }, now)
      if (!s.ok) return bad(s.why)
      return ok({ tier: 'data', applied: s.changed, where: s.where, ...(s.seed ? { seed: s.seed } : {}), ...(s.where === 'plot' ? { slot: s.slot } : {}),
        note: s.where === 'plot' ? 'That BAR is already planted on the farm; no second seed was made.'
          : s.changed ? 'The seed is in the player\'s Homestead satchel. They carry it to a bed and plant it.'
          : 'That seed is already in the satchel; nothing was added.' })
    }
    const r = await agentChange(db, home.id, playerId, args, now)
    if (r.tier === 'data') return ok({ tier: 'data', applied: true, ...(r.parcel !== undefined ? { parcel: r.parcel, note: 'A sealed parcel is on the player\'s shelf at the next load. They open it, then plant it.' } : { change: r.change, note: 'It shows on the player\'s next load.' }) })
    if (r.tier === 'rule') return ok({ tier: 'rule', applied: false, notYet: r.notYet, why: r.why,
      next: 'This is a rule-level change. It is kept on the farm as a not-yet. Bring it to Wendell as one board row.' })
    return bad(r.why)
  }
  const id = typeof args.changeId === 'string' ? args.changeId : ''
  if (id && args.revert === true) { const r = await agentRevert(db, home.id, playerId, id, lane, now); return r.ok ? ok({ reverted: id }) : bad(r.why ?? 'not reverted') }
  if (id && args.after !== undefined) { const r = await agentAfter(db, home.id, playerId, id, args.after, now); return r.ok ? ok({ afterAttached: id }) : bad(r.why ?? 'not attached') }
  const { weedsIn } = await import('@/lib/homestead/marked-weeds')
  return ok({ ...(await loadWorld(db, home.id, playerId)), weeds: await weedsIn(db, playerId) })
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

export { closeTool, pipelineStatusTool, pipelineNextTool, loopChecks, assetBriefTool, assetVerify, canonLookup, ontologyProfileTool, mechanicEval, facesLens, shamanIntake, type DoubtTheme, putContentTool, postTicketTool, putLiveFiles, readLiveFileTool, revertLiveFileTool, removeLiveFileTool, openUpload, putKitFiles, readKitFileTool, revertKitFileTool, removeKitFileTool, DOUBT_THEMES, DOUBT_OTHER } from './council-route-core-b-tail'

