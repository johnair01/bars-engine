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
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { characterRigRefusal } from '@/lib/board/character-rig'
import { GPU_TOOL_NAMES } from '@/lib/work/remote-gpu/gateway'
import { executionGrant, executionTool, laneForToken } from '@/lib/work/execution-access'
import { KAGGLE_TOOLS, kaggleGrant, kaggleTool } from '@/lib/work/kaggle-mcp'
import { CapabilityRefusal } from '@/lib/work/capability-profile'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { allTicketPages, ticketPages } from '@/lib/work/ticket-read'
import { givenToken, tokenMatches } from '@/lib/council/token'
import { memberToolAllowed, oauthConfigured, READ_ONLY_TOOLS, resourceMetadataUrl, SCOPE, SCOPE_NEWCOMER, SCOPE_READ, STEWARD_TOOLS, toolAllowedFor, verifyAccessToken, type Grant } from '@/lib/mcp-oauth'
import { stewardWorldsFor } from '@/lib/live/world-stewards'
import { MAX_DOCS, MAX_IDS, MAX_LIVE_FILES, MAX_ROWS, ROW_DATA, STRAND, TOOLS } from '@/lib/mcp/council-tools'
import { LANE_SLOT_RULE, laneForWorkToken } from '@/lib/work/lanes'
import { memberRows, memberRowsOf, rowsShow } from '@/lib/board/member-scope'
import { memberCanReadTicket, memberTicketRefusal, resolveCouncilAccess, type CouncilMemberScope } from '@/lib/council/access'
import { getContract, listApplicableMoves, getFixture } from '@/lib/cultivation/contract/gateway'
import { createHash } from 'node:crypto'
import { type SessionDoc } from '@/lib/board/session-write'
import { readAlignment, storeLookup } from '@/lib/board/bar-alignment'
import { sessionWrite } from '@/lib/board/session-write'
import { sessionWriteGoverned } from '@/lib/board/session-write-governed'
import { refuseOpenBlocks } from '@/lib/board/closing'
import { closeTicket, steerTicket } from '@/lib/work/queue'
import { postChatTicket } from '@/lib/work/chat-ticket'
import { amendTicket } from '@/lib/work/amend'
import { contractGaps, contractLine, contractOf } from '@/lib/work/contract'
import { readOntologyRecord } from '@/lib/board/ontology-records'
import { authorStamp, clientHost } from '@/lib/board/author'
import { afterBoardSave, checkChatAnswer } from '@/lib/board/chat-answer'
import { buildMoveLog, MOVES } from '@/lib/board/move-log'
import { edgesOfRow } from '@/lib/board/edges'
import { isLook } from '@/lib/board/session-write'
import { gateRow, type GateStore, type TicketLite } from '@/lib/board/row-gate'
import { backfillEdges, edgesAfterWrite, goalFrontier, listGoals, neighbours, writeEdges } from '@/lib/board/edges-db'
import { liveBuiltBy } from '@/lib/board/edges'
import { chargeDryRun, chargeOfNode, lookRecordDryRun } from '@/lib/board/charge-db'
import { agentOfSource, buildAward } from '@/lib/board/award'
import { boardOwnerId } from '@/lib/board/owner'
import { readRefPath, refPathOf } from '@/lib/board/ref-read'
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
import { PLAY_RESOURCE } from '@/lib/cultivation/chat/card'
import { readPlayResource } from '@/lib/cultivation/chat/card-html'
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
  assetBrief, canonBlock, evaluateMechanic, faceLens, nextLines, ontologyProfile, pipelineNext, pipelineStatus,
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

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const SERVER_NAME = 'council-board'
export const SERVER_VERSION = '1.11.0'
/** 2026-07-28 is stateless: each request names its version in `_meta`. The older three still open with `initialize`. */
export const MODERN_VERSIONS = ['2026-07-28']
export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
export const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
export const SKILLS_EXT = 'io.modelcontextprotocol/skills'
/** How long a client may cache the tool list, the skills and their files: one deploy changes them, so ten minutes. */
export const CACHE = { ttlMs: 600_000, cacheScope: 'public' as const }
export const NO_STORE = { 'Cache-Control': 'no-store' }
export const DESIGN_FACES = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage']
export const BOARD_DOC_COLLECTIONS = new Set(['lists', 'steps', 'contacts', 'shows', 'records'])

export type RpcId = string | number | null
export type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType: string; blob: string } }
export type ToolResult = { content: ToolContent[]; isError: boolean; structuredContent?: Record<string, unknown>; _meta?: Record<string, unknown> }

export const text = (value: unknown): ToolContent => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
})
export const ok = (value: unknown): ToolResult => ({ content: [text(value)], isError: false })
export const bad = (message: string): ToolResult => ({ content: [text(message)], isError: true })
export const pictureContent = (bytes: Uint8Array, type: string): ToolContent =>
  ({ type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: type })
/** A model is not an image block: a client reads it as an embedded resource and saves the exact bytes. */
export const modelContent = (bytes: Uint8Array, type: string, name: string): ToolContent =>
  ({ type: 'resource', resource: { uri: `council-model://${name}`, mimeType: type, blob: Buffer.from(bytes).toString('base64') } })


export function strandOf(args: Record<string, unknown>): { strand: string } | { error: string } {
  const raw = args.strand
  const strand = typeof raw === 'string' ? raw.trim() : ''
  if (!strand) return { error: 'this tool needs strand: a strand name, e.g. `hand-grip`' }
  if (!/^[A-Za-z0-9._-]+$/.test(strand))
    return { error: `${strand}: a strand name is letters, digits, dot, dash or underscore` }
  return { strand }
}

/** The row's own fields, which `rowErrors` (src/lib/board/rows.ts) checks: `kind`, `pass`, `lane` and the list's. */

export const BOX_TOOLS = [
  {name:'box_capabilities',description:'Read approved Box execution capabilities.',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:true}},
  {name:'box_exec',description:'Submit an approved exact-revision isolated job: Python argv, or a registered job name (see box_capabilities) with a commit and idempotency key.',inputSchema:{type:'object',additionalProperties:false,properties:{job:{type:'string'},repository:{type:'string'},commit:{type:'string'},profile:{type:'string'},argv:{type:'array',items:{type:'string'}},cwd:{type:'string'},timeout:{type:'integer'},idempotencyKey:{type:'string'}},required:['commit','idempotencyKey']},annotations:{readOnlyHint:false}},
  ...GPU_TOOL_NAMES.map(name=>({name,description:'Remote GPU job lifecycle (mock provider only; spend needs a signed approval). See box_gpu_capabilities.',inputSchema:{type:'object',additionalProperties:true,properties:{}},annotations:{readOnlyHint:name==='box_gpu_capabilities'}})),
  ...['box_status','box_logs'].map(name=>({name,description:'Read your execution state and terminal receipt.',inputSchema:{type:'object',properties:{jobId:{type:'string'}},required:['jobId']},annotations:{readOnlyHint:true}})),
]


/**
 * The claude-team lane's tools are the chatgpt lane's, renamed (Wendell, 2026-12-15: his Claude Team account as a
 * backup lane). The claim, fence, checkpoint and evidence rules are the same; they read the Claude Team allowlist
 * instead (src/lib/work/chatgpt-lane.ts LANE_SPECS), so a ChatGPT grant cannot work this lane or the other way round.
 */
export const toClaudeTeam = (text: string): string =>
  text.replace(/chatgpt_/g, 'claude_team_').replace(/\bchatgpt\b/g, 'claude-team').replace(/ChatGPT/g, 'Claude Team')
/**
 * The gemini lane's tools, renamed from the chatgpt lane's the same way (Wendell, 2026-12-20: "us being able to enroll
 * ourselves as a grammatical lane"). They read the Gemini allowlist, so no other lane's grant works them.
 */
export const toGemini = (text: string): string =>
  text.replace(/chatgpt_/g, 'gemini_').replace(/\bchatgpt\b/g, 'gemini').replace(/ChatGPT/g, 'Gemini')
const CHATGPT_LANE_TOOLS = TOOLS.filter((t) => t.name.startsWith('chatgpt_'))
TOOLS.push(...CHATGPT_LANE_TOOLS.map((t) => JSON.parse(toClaudeTeam(JSON.stringify(t))) as (typeof TOOLS)[number]))
TOOLS.push(...CHATGPT_LANE_TOOLS.map((t) => JSON.parse(toGemini(JSON.stringify(t))) as (typeof TOOLS)[number]))

export type Principal =
  | { via: 'council-token' }
  | { via: 'lane-token'; lane: string }
  | { via: 'oauth'; playerId: string; clientId: string; scope: Grant; access: 'admin' | 'member' | 'newcomer'; memberRole?: string; memberLanes?: string[]; memberPermissions?: string[]; memberCampaigns?: string[]; stewardWorlds?: string[] }

/** The council token and a `council` grant read and write; a `council:read` grant reads only; a `newcomer` grant reaches NEWCOMER_TOOLS only. */
export const scopeOf = (who: Principal): string => (who.via === 'oauth' ? who.scope : who.via === 'lane-token' ? SCOPE_READ : SCOPE)
export const LOOP_TOOL_NAMES = new Set<string>(LOOP_TOOLS.map((t) => t.name))
/** A lane token reads the board and calls the four work loop tools for its own lane; it never writes anything else. */
export const toolAllowedForWho = (who: Principal, tool: string): boolean => {
  if (who.via === 'lane-token') return READ_ONLY_TOOLS.includes(tool) || LOOP_TOOL_NAMES.has(tool)
  // A world steward (newcomer or member) also reaches world-local tools; stewardRefusal holds them to that world.
  if (isWorldSteward(who) && STEWARD_TOOLS.includes(tool)) return true
  if (who.via === 'oauth' && who.scope === SCOPE_NEWCOMER) return toolAllowedFor(SCOPE_NEWCOMER, tool)
  if (who.via === 'oauth' && who.access === 'member') return memberToolAllowed(tool, who.memberRole)
  return toolAllowedFor(scopeOf(who), tool)
}

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, {
    status: 401,
    headers: { ...NO_STORE, 'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl()}", scope="${SCOPE_READ}"` },
  })
}

export function notInvited(): NextResponse {
  return NextResponse.json({ error: 'Council access is invite-only' }, {
    status: 403,
    headers: { ...NO_STORE, 'WWW-Authenticate': `Bearer error="access_denied", resource_metadata="${resourceMetadataUrl()}"` },
  })
}

/** Who is calling: the council token (agents) or an OAuth access token (a claude.ai connector); otherwise a refusal. */
export async function authenticate(req: NextRequest): Promise<Principal | NextResponse> {
  const secret = process.env.COUNCIL_MENU_TOKEN
  const given = givenToken(req)
  if (secret && tokenMatches(given, secret)) return { via: 'council-token' }
  // A per-lane Box token: reads the board and runs registered Box jobs; it never writes the board.
  const lane = laneForToken(given)
  if (lane) return { via: 'lane-token', lane }
  // The lane's own WORK_TOKEN_<LANE>: reads the board and calls the work loop tools for its own lane only.
  const workLane = laneForWorkToken(given)
  if (workLane) return { via: 'lane-token', lane: workLane }
  if (given && oauthConfigured()) {
    const who = verifyAccessToken(given)
    if (who) {
      // A `newcomer` token (NPG-3) needs no invite: the gate keeps it to NEWCOMER_TOOLS, never the board.
      // A world steward grant adds the live-store tools for that world only (world-stewards.ts).
      if (who.scope === SCOPE_NEWCOMER) {
        const stewardWorlds = await stewardWorldsFor(who.playerId)
        return { via: 'oauth', ...who, access: 'newcomer', ...(stewardWorlds.length ? { stewardWorlds } : {}) }
      }
      const access = await resolveCouncilAccess(who.playerId)
      if (!access) return notInvited()
      const stewardWorlds = access.kind === 'member' ? await stewardWorldsFor(who.playerId) : []
      return {
        via: 'oauth',
        ...who,
        access: access.kind === 'member' ? 'member' : 'admin',
        ...(access.kind === 'member' ? { memberRole: access.role, memberLanes: access.lanes, memberPermissions: access.permissions, memberCampaigns: access.campaigns } : {}),
        ...(stewardWorlds.length ? { stewardWorlds } : {}),
      }
    }
  }
  if (!secret) return NextResponse.json({ error: 'COUNCIL_MENU_TOKEN not configured' }, { status: 503, headers: NO_STORE })
  return unauthorized()
}

export const isMember = (who: Principal) => who.via === 'oauth' && who.access === 'member'

export const memberScopeOf = (who: Principal): CouncilMemberScope => ({
  lanes: who.via === 'oauth' && Array.isArray(who.memberLanes) ? who.memberLanes : [],
  permissions: who.via === 'oauth' && Array.isArray(who.memberPermissions) ? who.memberPermissions : [],
  campaigns: who.via === 'oauth' && Array.isArray(who.memberCampaigns) ? who.memberCampaigns : [],
})
/** A newcomer or invited member named in a world-stewards grant (src/lib/live/world-stewards.ts). An admin needs none. */
export const isWorldSteward = (who: Principal): boolean =>
  who.via === 'oauth' && who.access !== 'admin' && Array.isArray(who.stewardWorlds) && who.stewardWorlds.length > 0
export const stewardWorldsOf = (who: Principal): string[] => (who.via === 'oauth' && Array.isArray(who.stewardWorlds) ? who.stewardWorlds : [])
export const isNewcomerGrant = (who: Principal) => who.via === 'oauth' && who.scope === SCOPE_NEWCOMER
export const extensionAllowed = (who: Principal) => !isMember(who) && !isNewcomerGrant(who)

/** Private references and owner-only foundry files are outside the invited-member read path. */
export function privateReferenceRefused(tool: string, args: Record<string, unknown>): boolean {
  if (tool !== 'read_picture' && tool !== 'resolve_reference') return false
  const values = Object.values(args).filter((v): v is string => typeof v === 'string')
  return values.some((v) => {
    const id = v.trim().toLowerCase()
    return id === 'private-reference'
      || id.startsWith('foundry-')
      || id.includes('/foundry-')
      || id.includes('/api/board/foundry-')
      || id.includes('private-reference')
      || id.includes('/board/refs/')
      || id.includes('/refs/')
  })
}

/**
 * The refusal for a member's call that names a row or picture outside their campaigns, or null when it may run. It sits
 * before every handler. The words do not say whether the thing exists.
 */
export async function memberScopeRefusal(tool: string, args: Record<string, unknown>, who: Principal): Promise<string | null> {
  if (!isMember(who)) return null
  const { campaigns } = memberScopeOf(who)
  const said = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  if (tool === 'show_look') {
    const id = said(args.id)
    if (!id) return 'Name the look by its id. list_open lists the open ones in your campaigns.'
    return (await memberRowsOf([id], campaigns)).has(id) ? null : `${id}: no row by that id in your campaigns.`
  }
  if (tool !== 'read_picture' && tool !== 'resolve_reference') return null
  const none = 'No picture by that name is shown in your campaigns.'
  if (tool === 'read_picture' && (said(args.docId) || args.collection !== undefined)) {
    // One way to name a picture per call, so a readable row cannot carry an unreadable hash past this check.
    if (said(args.id) || said(args.sha) || (said(args.collection) || 'rows') !== 'rows') return none
    const id = said(args.docId)
    return (await memberRowsOf([id], campaigns)).has(id) ? null : none
  }
  const asked = [args.id, args.sha].map(said).filter(Boolean)
  if (asked.length !== 1) return none
  const sha = /^[0-9a-f]{64}$/i.test(asked[0]) ? asked[0].toLowerCase() : shaFromUrl(asked[0])
  if (!sha || !campaigns.length) return none
  const shown = rowsShow(await memberRows(campaigns))
  if (shown({ sha })) return null
  return (await listPictures()).some((p) => p.sha === sha && !(p.path ?? '').includes('/refs/') && shown(p)) ? null : none
}

export function rpcResult(id: RpcId, result: Record<string, unknown>) {
  // Every 2026-07-28 result says whether it is complete; an older client ignores the field.
  return NextResponse.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } }, { headers: NO_STORE })
}

export function rpcError(id: RpcId, code: number, message: string, status = 200, data?: unknown) {
  const error = data === undefined ? { code, message } : { code, message, data }
  return NextResponse.json({ jsonrpc: '2.0', id, error }, { status, headers: NO_STORE })
}

export const INSTRUCTIONS = 'The Council Board on bars-engine. Store a picture with put_picture, post a question, position, '
  + 'term, cause or battle with post_rows, and see one back with read_picture. Every row carries its pass and a '
  + 'lane naming the environment that posted it. Run the reach test first (council/faces.yaml in '
  + 'six-faces-council, or the six-faces skill this server publishes). A question for Wendell is a row, never a line '
  + 'in a pull request. A round starts at pipeline_status and asset_brief, and asset_verify reads the judge receipt '
  + 'before its look posts. A character is composed with compose_sprite, from the parts list_sprite_parts answers: the '
  + 'tall 96x256 sheet and the stock 96x128 one, with the recipe and every source hash, and nothing published. '
  + 'Before a Wake Up, a build or a second try at a fix, call search_research with the subject in one or two plain words and read '
  + 'what fits: the answer is often already stored. next_move and work_begin hand you a first `recall`. '
  + 'Every piece of work is done by a named worker: call work_begin with ticketId, worker (his name) and summoner (who '
  + 'called him) before any move. A call with no worker is refused and lists the workers whose past work fits; call one of '
  + 'them, or name a new one. '
  + 'Play the five basic moves for real: each move is a create_custom_bar (moveType wakeUp, openUp, cleanUp, growUp or showUp, '
  + 'with `agent` set to that worker\'s name) first, then a log_move against the ticket with his workSession; a move no '
  + 'named worker\'s live claim signs is refused; a vibeulon is a felt shift only the board owner '
  + 'awards. See docs/move-protocol.md. Close every move by showing him its charge card: call show_look with the `closingRead.id` '
  + 'that log_move or work_finish answered, or give him `closingRead.url` if your client draws no cards. '
  + LANE_SLOT_RULE + ' work_begin refuses with no_slots_available only at that ceiling, or when the lane usage lamp reports the '
  + 'usage limit. A slot frees when the ticket closes, the claim is released, the heartbeat lapses, or usage resets. A '
  + 'chat holds one live claim.'

export const CAPABILITIES = {
  tools: { listChanged: false },
  resources: {},
  extensions: { [SKILLS_EXT]: {} },
}

/** The skills extension's methods and the resource reads behind them; null when the method is not one of them. */
export async function skillsMethod(id: RpcId, method: string, params: Record<string, unknown>, missing: number) {
  const uri = typeof params.uri === 'string' ? params.uri : ''
  switch (method) {
    case 'skills/list':
      return rpcResult(id, { skills: await listSkills(), ...CACHE })
    case 'skills/get': {
      const parsed = parseSkillUri(uri)
      const skill = parsed && parsed.rel === 'SKILL.md' ? await skillEntry(parsed.name) : null
      if (!skill) return rpcError(id, -32602, `No skill at ${uri || '(no uri)'}`, missing)
      return rpcResult(id, { skill, ...CACHE })
    }
    case 'resources/list': {
      const skills = await listSkills()
      const resources = skills.flatMap((s) => s.resources.map((r) => ({
        uri: r.uri, name: r.uri.replace('skill://', ''), size: r.size,
        mimeType: r.uri.endsWith('.md') ? 'text/markdown' : 'text/plain',
      })))
      return rpcResult(id, { resources: [LOOK_RESOURCE, PLAY_RESOURCE, ...resources], ...CACHE })
    }
    case 'resources/templates/list':
      return rpcResult(id, { resourceTemplates: [], ...CACHE })
    case 'resources/read': {
      // The look and play card pages (MCP Apps): ui:// resources, drawn beside their tool answers.
      const play = readPlayResource(uri)
      if (play) return rpcResult(id, { ...play, ...CACHE })
      const card = readLookResource(uri)
      if (card) return rpcResult(id, { ...card, ...CACHE })
      const file = await readSkillFile(uri)
      if (!file) return rpcError(id, -32602, `Resource not found: ${uri || '(no uri)'}`, missing)
      return rpcResult(id, { contents: [file], ...CACHE })
    }
    default:
      return null
  }
}

/** A look is a design look when it carries `look` (or kind look) and names a face. */
export function namesDesignFace(data: Record<string, unknown>): boolean {
  const faces = Array.isArray(data.faces) ? data.faces.join(' ') : typeof data.faces === 'string' ? data.faces : ''
  const named = faces.toLowerCase()
  return DESIGN_FACES.some((f) => named.includes(f))
}

export function isDesignLook(data: Record<string, unknown>): boolean {
  if (!data.look && data.kind !== 'look') return false
  return namesDesignFace(data)
}

/** A lane's work receipt: a branch's own check and still, shown so he can see what moved. Not a design pass. */
export function isLaneReceipt(data: Record<string, unknown>): boolean {
  return data.receipt === true
    && typeof data.lane === 'string' && data.lane.trim() !== ''
    && typeof data.pr === 'string' && data.pr.trim() !== ''
}

/** The sentence that refuses a design look without a sealed pass, or null when the look may be posted. */
export async function unsealedPass(docId: string, data: Record<string, unknown>): Promise<string | null> {
  if (isLaneReceipt(data)) {
    if (namesDesignFace(data))
      return `${docId}: a lane receipt may not name design faces; it shows what a branch did, not what the design says. `
        + 'Drop `faces`, or post a design pass first (`python3 council/tools/pass_check.py <pass.md> --seal`).'
    return null
  }
  if (!isDesignLook(data)) return null
  const refuse = (why: string) =>
    `${docId}: this look names design faces, so it needs a pass that ran the design steps. ${why} `
    + 'Run `python3 council/tools/pass_check.py <pass.md> --seal`, then post the look with `pass: <pass id>`.'
  const passId = typeof data.pass === 'string' ? data.pass.trim() : ''
  if (!passId) return refuse('Its `pass` field is empty.')
  const pass = await latestDoc('council', 'records', passId)
  if (!pass || pass.kind !== 'pass' || typeof pass.body !== 'string')
    return refuse(`The records doc "${passId}" is not a stored pass.`)
  const check = await latestDoc('council', 'records', `pass-check-${passId}`)
  let sealed: { ok?: unknown; sha256?: unknown } = {}
  try { sealed = JSON.parse(typeof check?.body === 'string' ? check.body : '{}') } catch { /* unsealed */ }
  if (sealed.ok !== true) return refuse(`The pass "${passId}" has no passing pass-check record.`)
  if (sealed.sha256 !== createHash('sha256').update(pass.body, 'utf8').digest('hex'))
    return refuse(`The pass "${passId}" changed after it was sealed.`)
  return null
}

/** The store reads the board gate needs (src/lib/board/row-gate.ts), over the council board. */
export const boardGateStore: GateStore = {
  exists: async (id) => (await latestDoc('council', 'rows', id)) !== null,
  candidates: async (query) => {
    const hits = await findDocs('council', 'rows', { query, kind: 'questions', limit: 30 }).catch(() => [])
    const rows = await Promise.all(hits.map(h => latestDoc('council', 'rows', h.docId)))
    const states = await readAnswers(hits.map(h => h.docId))
    return hits.flatMap((h, i) => rows[i] ? [{ id: h.docId, data: rows[i] as Record<string, unknown>, open: states[i]?.state === 'open' }] : [])
  },
  // Only the basis fields ticketReportsFailure reads, in pages, every open ticket: 500 whole bases neared 5 MB (2026-12-30).
  openTickets: async () => allTicketPages(ticketPages<TicketLite & { createdAt: Date }>(db, {
    where: Prisma.sql`state IN ('ready', 'claimed', 'held')`,
    fields: Prisma.sql`title, brief, state, result, jsonb_build_object('strand', basis -> 'strand', 'rows', basis -> 'rows',
      'checks', basis -> 'checks', 'check', basis -> 'check') AS basis` })),
}

/** The board gate refuses from this moment (2026-12-21 00:00 UTC); before it, the gate only warns. */
export const GATE_ENFORCE_FROM = Date.parse('2026-12-21T00:00:00Z')

export async function postRows(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const raw = args.docs
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS)
    return bad(`post_rows takes docs: one {docId, data} per row, at least one and at most ${MAX_ROWS}`)
  const writes: SessionDoc[] = []
  const pictures: StoredPicture[] = []
  const lineage: Record<string, unknown>[] = []
  const gateWarnings: string[] = []
  const contractShadow: string[] = []
  for (const entry of raw) {
    const doc = entry as Record<string, unknown> | null
    const docId = doc ? doc.docId : null
    if (typeof docId !== 'string' || !docId.trim())
      return bad("every row needs its docId, and a row's id is never a field of its data")
    const data = doc ? doc.data : null
    if (!data || typeof data !== 'object' || Array.isArray(data))
      return bad(`${docId}: data is the row itself, an object with kind, pass and its list's fields`)
    const unsealed = await unsealedPass(docId, data as Record<string, unknown>)
    if (unsealed) return bad(unsealed)
    const offSkeleton = characterRigRefusal(docId, data as Record<string, unknown>)
    if (offSkeleton) return bad(offSkeleton)
    // A row that puts a governed live page before the author needs that page's admissible inheritance receipt.
    const { lookRefusal } = await import('@/lib/work/inheritance-boundary')
    const ungated = await lookRefusal(data)
    if (ungated) return bad(`${docId}: ${ungated}`)
    // Lineage (Wendell, 2026-12-07): `replaces` and a bare string become `supersedes`, the field the board folds on, and a
    // look that names nothing replaces the open looks of its strand. Dry runs resolve it too, so the poster sees it first.
    const norm = normaliseSupersedes(docId, data as Record<string, unknown>)
    let rowData = norm.data
    let via = norm.from.length ? `renamed ${norm.from.join(', ')} to supersedes` : ''
    const strand = lookStrand(docId)
    if (rowData.look === true && !('supersedes' in rowData) && strand) {
      const sib = await findDocs('council', 'rows', { query: strand.stem, kind: 'questions', limit: 50 }).catch(() => [])
      const ids = sib.map(h => h.docId)
      const states = await readAnswers(ids)
      const implied = impliedPredecessors(docId, rowData, ids, new Set(states.filter(s => s.state === 'open').map(s => s.id)))
      if (implied.length) { rowData = { ...rowData, supersedes: implied }; via = `default: replaces the open looks of ${strand.stem}` }
    }
    const named = Array.isArray(rowData.supersedes) ? (rowData.supersedes as string[]) : []
    if (named.length && isLook(docId, rowData)) {
      const reads = await readAnswers(named.slice(0, 50))
      const rows = await Promise.all(named.slice(0, 50).map(id => latestDoc('council', 'rows', id)))
      const preds: Predecessor[] = reads.map((r, i) => ({ id: r.id, state: r.state, choice: r.choice, steer: r.steer, then: typeof (rows[i] as Record<string, unknown> | null)?.then === 'string' ? String((rows[i] as Record<string, unknown>).then) : undefined }))
      // The BAR a look serves travels down its strand: a look naming no record takes its predecessors' records.
      const bound = inheritRecordLinks(rowData, rows as (Record<string, unknown> | null)[])
      rowData = bound.data
      lineage.push({ id: docId, supersedes: named, ...(via ? { via } : {}), predecessors: preds,
        ...(bound.copied.length ? { servesFromPredecessors: bound.copied } : {}),
        ...(carryForwardNote(preds) ? { carry: carryForwardNote(preds) } : {}) })
    }
    // Design-contract shadow (ticket cmxt8xpb108i7kv9njq7vub8f): a character or place look names its contract.
    if (isLook(docId, rowData)) {
      const { lookContractFinding, contractGatesEnforced } = await import('@/lib/work/shadow')
      const cf = lookContractFinding(rowData)
      if (cf && contractGatesEnforced()) return bad(`${docId}: ${cf}`)
      if (cf) { contractShadow.push(`${docId}: ${cf}`); console.info('[contract-shadow]', JSON.stringify({ row: docId, lane: rowData.lane ?? null, finding: cf })) }
    }
    const gated = await gateRow(docId, rowData, boardGateStore)
    // Grace week: the worker routine, the ChatGPT lane and board reads do not send eye, ontology or strand yet. Until
    // GATE_ENFORCE_FROM the gate reports what it would refuse and the row posts; after it, the row is refused.
    if (gated.length && Date.now() >= GATE_ENFORCE_FROM) return bad(gated.join('\n'))
    gateWarnings.push(...gated)
    const lifted = await liftInlinePictures(rowData, { maker: 'mcp' })
    if (lifted.error) return bad(`${docId}: ${lifted.error}`)
    pictures.push(...lifted.pictures)
    writes.push({ collection: 'rows', docId, mode: 'set', data: lifted.data })
  }
  const dry = args.dry === true
  const source = authorStamp(who, byOf(args))
  const result = await sessionWriteGoverned(db, writes, dry, undefined, undefined, source)
  const edgeErrors = dry ? [] : await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  // A look should name the goal it serves (goal or links), so the frontier can find it. Reported, not refused yet.
  const noGoal = writes.filter(w => isLook(w.docId, w.data as Record<string, unknown>) && !edgesOfRow(w.docId, w.data as Record<string, unknown>).some(e => e.kind === 'serves')).map(w => w.docId)
  // Every look row posted answers with the page that opens straight on it (Wendell, 2026-12-10).
  const links = Object.fromEntries(writes.filter(w => isLook(w.docId, w.data as Record<string, unknown>)).map(w => [w.docId, lookUrl(w.docId)]))
  // A look should also name the research record (the BAR) it serves. Reported, not refused yet.
  const noRecord = writes.filter(w => isLook(w.docId, w.data as Record<string, unknown>) && !recordsServed(w.data as Record<string, unknown>).length).map(w => w.docId)
  return ok({ board: 'council', dry, ...result, pictures, postedAs: source,
    ...(Object.keys(links).length ? { links } : {}),
    ...(lineage.length ? { lineage } : {}),
    ...(contractShadow.length ? { contractShadow, contractNote: 'Posted. Logged in shadow mode: nothing is refused until CONTRACT_GATES=enforce.' } : {}),
    ...(gateWarnings.length ? { gateWarnings, gateNote: 'Posted, but from 2026-12-21 the board gate refuses these. Send eye, ontology and strand on a question, and no new causes row.' } : {}),
    ...(edgeErrors.length ? { edgeErrors } : {}),
    ...(noGoal.length ? { lacksGoal: noGoal, note: 'Give each look `goal` (a LensGoal id from the frontier tool) so it shows on its goal\'s frontier.' } : {}),
    ...(noRecord.length ? { lacksRecord: noRecord, recordNote: 'Give each look `links: [{to: "record:<id>", kind: "serves"}]`, the research record (BAR) it serves; later looks in its strand inherit it.' } : {}) })
}

export async function readRows(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const ids = Array.isArray(args.ids)
    ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
    : []
  if (ids.length === 0) return bad('read_rows needs ids: the rows to read')
  const collection = typeof args.collection === 'string' && args.collection.trim() ? args.collection : 'rows'
  if (isMember(who) && collection !== 'rows') {
    return bad('Invited members can read only board rows (collection "rows"). Private-reference records are not available.')
  }
  // A member reads their own campaigns' rows. Any other id answers as one that does not exist, with no near ids offered.
  if (isMember(who)) {
    const mine = await memberRowsOf(ids, memberScopeOf(who).campaigns)
    const at = await Promise.all(ids.map((id) => (mine.has(id) ? latestSavedAt('council', collection, id) : null)))
    return ok({ board: 'council', collection, docs: Object.fromEntries(ids.map((id) => [id, mine.get(id) ?? null])),
      savedAt: Object.fromEntries(ids.map((id, i) => [id, at[i]])) })
  }
  const found = await Promise.all(ids.map((id) => latestDoc('council', collection, id)))
  const sources = await Promise.all(ids.map((id) => latestSource('council', collection, id)))
  const saved = await Promise.all(ids.map((id) => latestSavedAt('council', collection, id)))
  const docs = Object.fromEntries(ids.map((id, i) => [id, found[i]]))
  // When each latest save arrived (ISO time), so a reader can tell a fresh record from a stale one.
  const savedAt = Object.fromEntries(ids.map((id, i) => [id, saved[i]]))
  // An id that holds nothing may be a near miss, so offer the closest documents instead of a bare null.
  const missing = ids.filter((_, i) => found[i] === null)
  let didYouMean: Record<string, DocMatch[]> | undefined
  if (missing.length > 0) {
    try {
      const guesses = Object.fromEntries(await Promise.all(missing.map(async (id) =>
        [id, await findDocs('council', collection, { query: id, limit: 5 })] as const)))
      const named = Object.fromEntries(Object.entries(guesses).filter(([, v]) => v.length > 0))
      if (Object.keys(named).length > 0) didYouMean = named
    } catch { /* suggestions are a courtesy; the read itself stands */ }
  }
  // Who wrote each latest save: `board` is his own page; `mcp:...` is a board-server write, an agent's hand.
  const postedVia = Object.fromEntries(ids.map((id, i) => [id, sources[i]]))
  return ok({ board: 'council', collection, docs, postedVia, savedAt, ...(didYouMean ? { didYouMean } : {}) })
}

export async function findRecords(args: Record<string, unknown>): Promise<ToolResult> {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const collection = str(args.collection) ?? 'records'
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : undefined
  let page
  try {
    page = await findDocsPage('council', collection, { query: str(args.query), kind: str(args.kind), status: str(args.status), limit })
  } catch (e) {
    return bad(`find_records could not search ${collection}: ${errText(e)}`)
  }
  // servedFrom says which table answered: a silent fallback to board_saves shows here instead of hiding.
  let audit
  if (args.audit === true) {
    try { audit = await headsAudit('council') } catch (e) { audit = { error: errText(e) } }
  }
  return ok({ board: 'council', collection, count: page.hits.length, servedFrom: page.servedFrom,
    ...(page.fallbackReason ? { fallbackReason: page.fallbackReason } : {}), ...(audit ? { headsAudit: audit } : {}), hits: page.hits })
}

export async function putPicture(args: Record<string, unknown>): Promise<ToolResult> {
  let data = typeof args.data === 'string' ? args.data : ''
  let type = typeof args.type === 'string' ? args.type : undefined
  const from = typeof args.from === 'string' ? args.from.trim() : ''
  if (data && from) return bad('put_picture takes data or from, not both')
  if (from) {
    // A copy on the server: a picture the store already holds (a Foundry crop, a private reference) moves onto the
    // stills path without its bytes passing through the caller. The source is read with its hash checked.
    const ref = await resolveReference(from)
    if (!ref) return bad(`put_picture could not find ${from}; give a foundry-image ID, a stills URL or a sha256`)
    try {
      const got = await referencePictureBytes(ref)
      data = got.bytes.toString('base64')
      type = got.type
    } catch (e) {
      return bad(e instanceof ReferenceReadError ? e.message : `put_picture could not read ${from}: ${errText(e)}`)
    }
  }
  if (!data) return bad('put_picture needs data (the picture as base64 or a data:image URI) or from (a stored picture ID)')
  const stored = await storePicture({
    data,
    type,
    round: typeof args.round === 'string' ? args.round : undefined,
    maker: typeof args.maker === 'string' ? args.maker : 'mcp',
    path: typeof args.path === 'string' ? args.path : undefined,
  })
  if (stored.error || !stored.picture) return bad(stored.error ?? 'the picture was not stored')
  return ok(stored.picture)
}

export function researchPage(args: Record<string, unknown>) {
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) ? Math.max(1, Math.min(args.limit, 50)) : 10
  const offset = typeof args.offset === 'number' && Number.isSafeInteger(args.offset) ? Math.max(0, args.offset) : 0
  return { limit, offset }
}

export async function searchResearch(args: Record<string, unknown>): Promise<ToolResult> {
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  if (query.length > 300) return bad('The research query is limited to 300 characters.')
  const { limit, offset } = researchPage(args)
  const matches = await findResearch(query, limit + 1, offset)
  return ok({ records: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null })
}

export async function listResearchImages(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.researchId !== 'string' || !args.researchId.trim()) return bad('Supply a research ID.')
  const { limit, offset } = researchPage(args)
  const matches = await listResearchReferences(args.researchId, limit + 1, offset)
  // Files deposited through foundry_file_* belong to the study too; each names the call that answers it.
  const files = offset === 0 ? await listResearchFiles(args.researchId, 100).catch(() => []) : []
  const resolved = (await Promise.all(files.map(f => resolveReference(f.id)))).filter(Boolean)
  return ok({ references: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null, files: resolved })
}

export async function registerExistingBibleReference(args: Record<string, unknown>): Promise<ToolResult> {
  if (Object.keys(args).some(k => k !== 'sheetId' && k !== 'dryRun') ||
      typeof args.sheetId !== 'string' ||
      (args.dryRun !== undefined && typeof args.dryRun !== 'boolean')) return bad('Supply a reviewed sheet ID and optional boolean dryRun.')
  try {
    return ok(await registerReviewedStoredReference(reviewedBibleAssociation(args.sheetId), args.dryRun !== false))
  } catch (error) {
    return bad(error instanceof Error ? error.message : 'Stored reference registration refused.')
  }
}

export async function publishResearchImage(args: Record<string, unknown>): Promise<ToolResult> {
  try {
    const { bytes, fileId } = await readFoundryAttachment(args.file)
    const source = typeof args.source === 'string' ? args.source.trim() : ''
    if (!source) return bad('Supply the source of the file.')
    return ok(await publishFoundryEvidence(bytes, { ...args, source: `${source} (host file ${fileId})` }))
  } catch (error) {
    if (error instanceof FoundryInputError) return bad(error.message)
    throw error
  }
}

/** A stored model is answerable as an embedded resource, so a client can manufacture from the original GLB instead of
 * opening a link it cannot authenticate. The bytes are read back from the store and verified against the receipt's hash. */
export async function readResearchModel(args: Record<string, unknown>): Promise<ToolResult> {
  const docId = typeof args.docId === 'string' ? args.docId.trim() : ''
  if (!docId.startsWith('foundry-model-')) return bad('Supply the model reference ID as docId.')
  const asked = typeof args.sha === 'string' ? args.sha.trim() : ''
  if (!/^[0-9a-f]{64}$/i.test(asked)) return bad('A model reference requires its SHA-256.')
  const sha = asked.toLowerCase()
  const reference = await latestDoc('council', 'records', docId)
  const hashes = [reference?.original, reference?.published]
    .map(file => (file as { sha?: string } | undefined)?.sha)
  if (reference?.recordType !== 'model-reference' || !hashes.includes(sha)) {
    return bad('The SHA-256 is not attached to this model reference.')
  }
  const got = await verifiedReference(sha)
  if (!got) return bad('The model reference was not found.')
  if (got.type !== MODEL_TYPE) return bad('That reference holds an image. Read it with read_picture.')
  if (got.bytes.length > MAX_FOUNDRY_SOURCE_BYTES) {
    return bad('This model exceeds the MCP limit. Use the Council owner download.')
  }
  return { content: [modelContent(got.bytes, got.type, docId)], isError: false }
}

/** The picture, then a text receipt for it (2026-12-23). A client that drops image blocks was answered `{}` and could
 * not tell an empty read from an unseen picture; the receipt says which bytes were sent and that they must be seen. */
function seenPicture(bytes: Uint8Array, type: string, sha?: string): ToolResult {
  const hash = createHash('sha256').update(bytes).digest('hex')
  const ext = type === 'image/jpeg' ? 'jpg' : type.slice(6)
  const link = sha ? ` https://bars-engine.vercel.app/board/stills/sha/${sha}.${ext}` : ''
  return {
    content: [pictureContent(bytes, type), text(`Picture receipt: sha256 ${hash}, ${bytes.length} bytes, ${type}.${link} `
      + 'The pixels are in this result\'s image block. If you see no image, your client dropped it: you have not seen the picture.'
      + (sha ? ` To open it from Drive, call foundry_file_export_drive with still ${sha}.` : ''))],
    isError: false,
  }
}

/** Who may read the refs namespace: the people /board/refs serves, the council token and the board owner's grant. */
const readsRefs = (who?: Principal): boolean => !!who && (who.via === 'council-token' || (who.via === 'oauth' && who.access === 'admin'))

export async function readPicture(args: Record<string, unknown>, who?: Principal): Promise<ToolResult> {
  // A look's reference (sheet 05A, a walk's frames) lives in the refs namespace, which only /board/refs served, so a
  // session whose network refused bars-engine.vercel.app could list it and never read it (2027-01-01, ticket
  // cmyc9nxgr03sp34gpwrkke7kc). The path, or its /board/refs link, reads it here behind the same gate.
  const refAsked = [args.path, args.id, args.sha].find((v): v is string => typeof v === 'string' && !!refPathOf(v))
  if (refAsked || args.namespace === 'refs') {
    const p = refAsked ? refPathOf(refAsked) : null
    if (!p) return bad('A reference is read by its path, council/callsheets/stills/<look>/refs/<file>, as path.')
    if (!readsRefs(who)) return bad('A reference is read by the board owner or a council session, as /board/refs is.')
    const got = await readRefPath(p)
    if (!got) return bad(`${p}: that reference has not been pushed.`)
    const bytes = Buffer.from(await new Response(got.body).arrayBuffer())
    const view = await viewablePicture(bytes, got.type)
    if (!view.preview) return seenPicture(view.bytes, view.type)
    return {
      content: [
        text(`${p}: a ${view.edge}px WebP view of the ${bytes.length}-byte original (sha256 ${sha256Of(bytes)}).`),
        pictureContent(view.bytes, view.type),
      ],
      isError: false,
    }
  }
  const asked = typeof args.sha === 'string' ? args.sha.trim() : ''
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  const docId = typeof args.docId === 'string' ? args.docId.trim() : ''
  // A foundry ID answers its own picture whatever namespace the caller names: the record says which bytes it holds.
  const foundryId = [id, docId].find(v => v.startsWith('foundry-')) ?? ''
  if (foundryId || id || args.namespace === 'private-reference') {
    if (!foundryId && !id) return bad('Supply the reference ID (foundry-image-... or foundry-file-...) as id.')
    const ref = await resolveReference(foundryId || id)
    if (!ref) return bad(`${foundryId || id} is not a picture the store holds. resolve_reference says what an ID names.`)
    if (ref.kind === 'model-reference') return bad('That reference is a 3D model. Read it with read_research_model.')
    if (asked && ref.kind !== 'still') {
      const sha = /^[0-9a-f]{64}$/i.test(asked) ? asked.toLowerCase() : ''
      if (!sha || ![ref.sha, ref.originalSha].includes(sha)) return bad(`The SHA-256 is not attached to ${ref.id}.`)
    }
    try {
      const got = await referencePictureBytes(ref)
      const view = await viewablePicture(got.bytes, got.type)
      if (!view.preview) return seenPicture(view.bytes, view.type, ref.kind === 'still' ? ref.sha : undefined)
      return {
        content: [
          text(`${ref.id}: a ${view.edge}px WebP view of the ${got.bytes.length}-byte original (sha256 ${sha256Of(got.bytes)}); `
            + `the original is at ${ref.links.owner ?? ref.links.public ?? 'the owner download'}.`),
          pictureContent(view.bytes, view.type),
        ],
        isError: false,
      }
    } catch (error) {
      if (error instanceof ReferenceReadError) return bad(error.message)
      throw error
    }
  }
  let sha = /^[0-9a-f]{64}$/i.test(asked) ? asked.toLowerCase() : shaFromUrl(asked) ?? ''

  if (!sha && typeof args.docId === 'string' && args.docId.trim() && typeof args.field === 'string' && args.field.trim()) {
    const collection = typeof args.collection === 'string' && args.collection.trim() ? args.collection : 'rows'
    const doc = await latestDoc('council', collection, args.docId)
    const held = doc ? valueAt(doc, args.field) : undefined
    if (typeof held === 'string') {
      sha = shaFromUrl(held) ?? ''
      if (!sha && held.startsWith('data:image')) {
        const decoded = decodePicture(held)
        if (decoded) return seenPicture(decoded.bytes, decoded.type)
        return bad(`${args.docId}: the picture at ${args.field} cannot be read`)
      }
    }
    if (!sha) return bad(`${args.docId} holds no stored picture at ${args.field}`)
  }
  if (!sha) return bad('read_picture needs a sha256, a board URL, or a docId and field')

  const got = await readPictureBytes(sha)
  if (!got) return bad(`the content store does not hold ${sha}`)
  const type = typeof args.type === 'string' && args.type.startsWith('image/') ? args.type : got.type
  return seenPicture(got.bytes, type, sha)
}

export async function resolveReferenceTool(args: Record<string, unknown>): Promise<ToolResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return bad('Supply an ID or link as id.')
  if (id.startsWith('uaf:')) { try { return ok(await resolveAssetAnswer(id)) } catch (e) { return bad(errText(e)) } }
  const ref = await resolveReference(id)
  if (!ref) return bad(`${id} names nothing the store holds. A private picture needs its foundry-image- or foundry-file- ID, not its hash alone.`)
  return ok(ref)
}

export async function listPicturesTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const round = typeof args.round === 'string' && args.round.trim() ? args.round.trim() : undefined
  const pictures = await listPictures(round)
  if (!isMember(who)) return ok({ pictures })
  // Private refs live under /refs/ and are not part of the invited-member read path; a still shows only where a row of
  // the member's own campaigns shows it.
  const shown = rowsShow(await memberRows(memberScopeOf(who).campaigns))
  return ok({
    pictures: pictures.filter((p) =>
      shown(p) && !(p.path ?? '').includes('/refs/') && !p.url.includes('/board/refs/') && p.round !== 'refs'),
  })
}

export async function postBoardDocs(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const raw = args.docs
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DOCS)
    return bad(`post_board_docs takes docs, at least one and at most ${MAX_DOCS}`)
  const writes: SessionDoc[] = []
  for (const entry of raw) {
    const doc = entry as Record<string, unknown> | null
    const collection = doc ? doc.collection : null
    const docId = doc ? doc.docId : null
    if (typeof collection !== 'string' || !BOARD_DOC_COLLECTIONS.has(collection))
      return bad(`a board document's collection is one of ${[...BOARD_DOC_COLLECTIONS].join(', ')}`)
    if (typeof docId !== 'string' || !docId.trim()) return bad(`${collection}: every document needs its docId`)
    const data = doc ? doc.data : null
    if (!data || typeof data !== 'object' || Array.isArray(data)) return bad(`${collection}/${docId}: data is the document`)
    const mode = doc && (doc.mode === 'set' || doc.mode === 'update') ? doc.mode : undefined
    writes.push(mode ? { collection, docId, mode, data } : { collection, docId, data })
  }
  const dry = args.dry === true
  const source = authorStamp(who, byOf(args))
  const open = await refuseOpenBlocks(db, writes)
  if (open) return bad(open)
  const result = await sessionWriteGoverned(db, writes, dry, undefined, undefined, source)
  const edgeErrors = dry ? [] : await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  return ok({ board: 'council', dry, ...result, postedAs: source, ...(edgeErrors.length ? { edgeErrors } : {}) })
}

export const byOf = (args: Record<string, unknown>) => typeof args.by === 'string' && args.by.trim() ? args.by.trim().slice(0, 80) : undefined
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400)
