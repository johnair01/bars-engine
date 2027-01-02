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
import { memberToolAllowed, oauthConfigured, publicOrigin, READ_ONLY_TOOLS, resourceMetadataUrl, SCOPE, SCOPE_NEWCOMER, SCOPE_READ, STEWARD_TOOLS, toolAllowedFor, verifyAccessToken } from '@/lib/mcp-oauth'
import { cancelInvite, createInvite, inviteView, stewardRefusal, stewardWorld, stewardWorldsFor, worldGrantView } from '@/lib/live/world-stewards'
import { giftOf } from '@/lib/live/gift-page'
import { privatePlayAuthConfigured } from '@/lib/cultivation/chat/auth'
import { MAX_DOCS, MAX_IDS, MAX_LIVE_FILES, MAX_ROWS, PLAY_TOOL_NAMES, ROW_DATA, STRAND } from '@/lib/mcp/council-tools'
import { publishedTypesOf, serverVersion, toolsFor } from '@/lib/mcp/tool-catalog'
import { readOldForm, withOldFormNote } from '@/lib/mcp/stale-args'
import { callOrientationStatus, callOrientationWalk } from '@/lib/orientation/checks'
import { callComputerStatus, callMarkWeed } from '@/lib/computer/commons-computer'
import { laneForWorkToken } from '@/lib/work/lanes'
import { memberCanReadTicket, memberTicketRefusal, resolveCouncilAccess, type CouncilMemberScope } from '@/lib/council/access'
import { hexagramPool, type PoolDb } from '@/lib/oracle-bridge/pool'
import { oracleRoute } from '@/lib/oracle-bridge/route'
import { getContract, listApplicableMoves, getFixture } from '@/lib/cultivation/contract/gateway'
import { createHash } from 'node:crypto'
import { type SessionDoc } from '@/lib/board/session-write'
import { readAlignment, storeLookup } from '@/lib/board/bar-alignment'
import { sessionWrite } from '@/lib/board/session-write'
import { sessionWriteGoverned } from '@/lib/board/session-write-governed'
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
import { gateRow, type GateStore } from '@/lib/board/row-gate'
import { backfillEdges, edgesAfterWrite, goalFrontier, listGoals, neighbourPage, neighbours, resolveGoalNode, writeEdges } from '@/lib/board/edges-db'
import { liveBuiltBy } from '@/lib/board/edges'
import { chargeDryRun, chargeOfNode, lookRecordDryRun } from '@/lib/board/charge-db'
import { agentOfSource, buildAward } from '@/lib/board/award'
import { boardOwnerId } from '@/lib/board/owner'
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
import { LOOK_RESOURCE, LOOK_TOOLS, answerLook, askLook, confirmRemove, dealDeck, decisionQueue, foldLook, readLookResource, showLook, type AppResult }
  from '@/lib/board/look-app/look'
import { PLAY_CARD_URI, playCardView } from '@/lib/cultivation/chat/card'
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
import { callBlockbenchTool } from '@/lib/mcp/blockbench-tools'
import { LEDGER_MCP_TOOLS, callLedgerMcpTool } from '@/lib/mcp/ledger-tools'
import { LOOP_TOOLS, callLoopMcpTool } from '@/lib/mcp/loop-tools'
import { CUSTOM_BAR_MCP_TOOLS, callCustomBarMcpTool } from '@/lib/mcp/custom-bars'
import { BAR_QUERY_TOOLS, BAR_QUERY_TOOL_NAMES, callBarQueryTool, type Deps as BarQueryDeps } from '@/lib/mcp/bar-query'
import { workLoopGate } from '@/lib/mcp/work-gate'
import { postFeedbackTool } from '@/lib/mcp/feedback-tools'
import { MCP_CORS_HEADERS } from '@/lib/mcp/cors'
import { checkoutTestPlayer, playAsTestPlayer, recheckoutTestPlayer, releaseTestPlayer } from '@/lib/mcp/test-player-checkout'

import {
  BOARD_DOC_COLLECTIONS,
  BOX_TOOLS,
  CACHE,
  CAPABILITIES,
  DESIGN_FACES,
  DOUBT_OTHER,
  DOUBT_THEMES,
  DoubtTheme,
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
  SKILLS_EXT,
  ToolContent,
  ToolResult,
  amendTool,
  answerRowTool,
  assetBriefTool,
  assetVerify,
  authenticate,
  awardVibeulonTool,
  bad,
  boardGateStore,
  byOf,
  canonLookup,
  chatgptTool,
  claudeContextTool,
  closeTool,
  errText,
  extensionAllowed,
  facesLens,
  farmWorldTool,
  findRecords,
  isDesignLook,
  isLaneReceipt,
  isMember,
  isNewcomerGrant,
  isWorldSteward,
  newcomerComputerQualified,
  stewardWorldsOf,
  listPicturesTool,
  listResearchImages,
  listTickets,
  logMoveTool,
  loopChecks,
  mechanicEval,
  memberScopeOf,
  memberScopeRefusal,
  modelContent,
  namesDesignFace,
  notInvited,
  ok,
  ontologyProfileTool,
  pictureContent,
  pipelineNextTool,
  pipelineStatusTool,
  postBoardDocs,
  postRows,
  postTicketTool,
  privateReferenceRefused,
  publishResearchImage,
  putContentTool,
  openUpload,
  putKitFiles,
  putLiveFiles,
  putPicture,
  readKitFileTool,
  readLiveFileTool,
  readPicture,
  readResearchModel,
  readRows,
  readTicket,
  registerExistingBibleReference,
  removeKitFileTool,
  removeLiveFileTool,
  researchPage,
  resolveReferenceTool,
  revertKitFileTool,
  revertLiveFileTool,
  rpcError,
  rpcResult,
  scopeOf,
  searchResearch,
  shamanIntake,
  skillsMethod,
  steerTool,
  strandOf,
  text,
  ticketCheck,
  toClaudeTeam,
  toolAllowedForWho,
  unauthorized,
  unsealedPass,
} from '@/lib/mcp/council-route-core'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * The tools' first names had a dot (pipeline.status). The Anthropic API accepts only ^[a-zA-Z0-9_-]{1,128}$ for a
 * tool name, so a client that forwards the list (Wizardgenie) got a 400. The dotted names still work on tools/call.
 */
const LEGACY_TOOL_NAMES: Record<string, string> = {
  'pipeline.status': 'pipeline_status',
  'pipeline.next': 'pipeline_next',
  'loop.checks': 'loop_checks',
  'asset.brief': 'asset_brief',
  'asset.verify': 'asset_verify',
  'canon.lookup': 'canon_lookup',
  'ontology.profile': 'ontology_profile',
  'mechanic.eval': 'mechanic_eval',
  'faces.lens': 'faces_lens',
}

async function callTool(rawName: string, args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const name = LEGACY_TOOL_NAMES[rawName] ?? rawName
  if (name === 'checkout_test_player') {
    if (Object.keys(args).length) return bad('checkout_test_player takes no arguments')
    try {
      const result = await checkoutTestPlayer(who)
      return result.ok ? ok(result) : bad(result.error)
    } catch { return bad('Test player checkout failed without creating a playable session.') }
  }
  if (name === 'recheckout_test_player') {
    if (Object.keys(args).length !== 2 || typeof args.email !== 'string' || typeof args.playerId !== 'string') return bad('recheckout_test_player needs only the retained disposable email and exact playerId')
    try {
      const result = await recheckoutTestPlayer(who, args.email, args.playerId)
      return result.ok ? ok(result) : bad(result.error)
    } catch { return bad('Test player recheckout failed without issuing a playable link.') }
  }
  if (name === 'release_test_player') {
    if (Object.keys(args).length !== 1 || typeof args.email !== 'string') return bad('release_test_player needs only the disposable email')
    const result = await releaseTestPlayer(who, args.email.trim().toLowerCase())
    return result.ok ? ok(result) : bad('error' in result && typeof result.error === 'string' ? result.error : 'Test player not found.')
  }
  if (name === 'play_as_test_player') {
    // The call meets what the test player's own newcomer connection would: the grant check, the steward hold, the work gate.
    const result = await playAsTestPlayer(who, args, {
      newcomerOf: async (playerId) => {
        const stewardWorlds = await stewardWorldsFor(playerId)
        const computerQualified = await newcomerComputerQualified(playerId)
        return { via: 'oauth', playerId, clientId: 'test-player', scope: SCOPE_NEWCOMER, access: 'newcomer', ...(stewardWorlds.length ? { stewardWorlds } : {}), ...(computerQualified ? { computerQualified } : {}) }
      },
      allowed: toolAllowedForWho,
      run: async (tool, toolArgs, as) => {
        if (isWorldSteward(as) && STEWARD_TOOLS.includes(tool)) {
          const why = stewardRefusal(tool, toolArgs, stewardWorldsOf(as))
          if (why) return bad(why)
        } else {
          const gate = await workLoopGate({ name: tool, args: toolArgs, db, actor: as.via })
          if (gate) return { content: gate.content, isError: gate.isError }
        }
        return callTool(tool, toolArgs, as)
      },
    })
    return result.ok ? ok(result) : bad(result.error)
  }
  const loop = await callLoopMcpTool(name, args, who, db)
  if (loop) return loop
  if (KAGGLE_TOOLS.some(t => t.name === name)) {
    try {
      return ok(await kaggleTool(who, name, args, process.env, fetch, db, {
        store: (i) => storePicture(i),
        read: async (sha) => readPictureBytes(sha),
      }))
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      return bad(e instanceof CapabilityRefusal || /^(gpu_recipe_not_reviewed|Receive [\w ]+)$/.test(m) ? m : 'Kaggle request refused or upstream unavailable')
    }
  }
  if (BOX_TOOLS.some(t=>t.name===name)) {
    try { return ok(await executionTool(db,who,name,args)) } catch { return bad('Execution request refused') }
  }
  if (name === 'post_rows') return postRows(args, who)
  if (name === 'search_research') return searchResearch(args)
  if (name === 'list_research_references') return listResearchImages(args)
  if (name === 'read_research_model') return readResearchModel(args)
  if (name === 'extract_aesthetic_bar') {
    if (typeof args.barId !== 'string' || Object.keys(args).some(key => key !== 'barId')) return bad('Expected only a pilot BAR ID.')
    try {
      const result = await compostLivingArchitecture1A(args.barId)
      return { content: [text(result.receipt), pictureContent(result.bytes, 'image/png')], isError: false }
    } catch { return bad('Pilot BAR extraction refused or source verification failed.') }
  }
  if (name === 'register_existing_bible_reference') return registerExistingBibleReference(args)
  if (name === 'publish_research_image') return publishResearchImage(args)
  if (name === 'read_rows') return readRows(args, who)
  if (name === 'find_records') return findRecords(args)
  if (name === 'put_picture') return putPicture(args)
  if (name === 'read_picture') return readPicture(args)
  if (name === 'list_pictures') return listPicturesTool(args, who)
  if (name === 'post_board_docs') return postBoardDocs(args, who)
  if (name === 'list_tickets') return listTickets(args, who)
  if (name === 'capability_view') {
    const { capabilityView } = await import('@/lib/work/capability-view')
    let discovered: string[] | null = null
    if (args.discover === true && kaggleGrant(who)) {
      try {
        const r = await kaggleTool(who, 'kaggle_list_tools', {}) as { tools?: { name?: unknown }[] }
        discovered = (r.tools ?? []).map(t => t.name).filter((n): n is string => typeof n === 'string')
      } catch { /* discovery unavailable: report without it */ }
    }
    return ok({ board: 'council', discovery: discovered ? 'listed' : 'not run', operations: capabilityView(who, discovered) })
  }
  if (name === 'worker_health') {
    const { workerHealth, preflight } = await import('@/lib/work/worker-health')
    const r = await workerHealth(db)
    if (typeof args.lane !== 'string' || !args.lane) return ok({ board: 'council', ...r })
    const equivalent = Array.isArray(args.equivalent) ? args.equivalent.filter((x): x is string => typeof x === 'string') : []
    return ok({ board: 'council', ...r, preflight: preflight({ lane: args.lane, lanes: [args.lane], equivalent, attempts: typeof args.attempts === 'number' ? args.attempts : 0 }, r.lanes) })
  }
  if (name === 'claude_context') return claudeContextTool(args, who)
  if (name === 'ticket_check') return ticketCheck(args, who)
  if (name === 'inheritance_check') {
    const t = typeof args.ticketId === 'string' ? await db.workTicket.findUnique({ where: { id: args.ticketId }, select: { basis: true, brief: true } }) : null
    if (typeof args.ticketId === 'string' && !t) return bad(`No ticket ${args.ticketId}`)
    const { inheritanceCheck } = await import('@/lib/work/inheritance-boundary')
    const r = await inheritanceCheck(args, t?.basis ?? null, undefined, t?.brief)
    return 'error' in r ? bad(String(r.error)) : ok(r)
  }
  if (name === 'read_ticket') return readTicket(args, who)
  if (name === 'bar_alignment') {
    if (typeof args.id !== 'string' || !args.id.trim()) return bad('bar_alignment needs id')
    const id = args.id.trim()
    const got = await readAlignment(id, storeLookup(db as never), async node => (await neighbours(node, { direction: 'out', limit: 100 }).catch(() => [])).map(l => ({ node: l.node, kind: l.kind })))
    if (!got) return bad(`No record ${id}`)
    // The native campaign behind the record: the record itself when it is one, else the campaign it declares.
    const campaign = got.campaign ?? (got.isCampaign ? id : null)
    if (!campaign) return ok({ board: 'council', ...got })
    try {
      const { readNativeCampaign } = await import('@/lib/campaign/native-campaign')
      const council = !isMember(who) && scopeOf(who) === SCOPE
      const playerId = who.via === 'oauth' ? who.playerId : process.env.COUNCIL_MENU_PLAYER_ID
      return ok({ board: 'council', ...got, native: await readNativeCampaign(db, campaign, { council, playerId }) })
    } catch (e) { return ok({ board: 'council', ...got, native: { status: 'unavailable', error: errText(e) } }) }
  }
  if (name === 'graph_subgraph') {
    const { subgraph, exportGraph } = await import('@/lib/graph/subgraph')
    const { serverSubgraphReader } = await import('@/lib/graph/subgraph-db')
    const reader = serverSubgraphReader()
    try {
      if (args.export === true) return ok({ board: 'council', ...(await exportGraph(reader, typeof args.limit === 'number' ? args.limit : 5000)) })
      if (typeof args.root !== 'string' || !args.root.trim()) return bad('graph_subgraph needs root, or export: true')
      const kinds = Array.isArray(args.kinds) ? args.kinds.filter((k): k is string => typeof k === 'string') : undefined
      return ok({ board: 'council', ...(await subgraph(args.root, typeof args.depth === 'number' ? args.depth : 2, reader, kinds)) })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'graph_neighbors') {
    if (typeof args.node !== 'string' || !args.node.trim()) return bad('graph_neighbors needs node')
    const dir = args.direction === 'out' || args.direction === 'in' ? args.direction : 'both'
    // One page with the whole count of each kind and a cursor, so a capped page never hides what is left (2026-12-30).
    const { links, counts, more, next } = await neighbourPage(args.node, { direction: dir, kind: typeof args.kind === 'string' ? args.kind : undefined,
      limit: typeof args.limit === 'number' ? args.limit : undefined, before: typeof args.before === 'string' ? args.before : undefined })
    const [charge, found] = await Promise.all([chargeOfNode(args.node), resolveGoalNode(args.node.trim())])
    // Only the council's own goals are named here; another player's goal keeps its title to itself.
    const { playerId: owner, ...goalFacts } = found ?? { playerId: null }
    const goal = owner && owner === process.env.COUNCIL_MENU_PLAYER_ID ? goalFacts : null
    // A pull request node also answers what GitHub says of it now.
    const node = args.node.trim()
    const [pull] = node.startsWith('pr:') ? await (await import('@/lib/board/pr-state')).readPulls([node]) : []
    return ok({ board: 'council', node: args.node, ...(goal ? { goal } : {}), links, counts, more, ...(next ? { next } : {}), ...(charge ? { charge } : {}), ...(pull ? { pull } : {}) })
  }
  if (name === 'oracle_route') {
    const r = await oracleRoute(args, hexagramPool(db as unknown as PoolDb))
    return r.status === 'refused' ? bad(JSON.stringify(r)) : ok(r)
  }
  if (name === 'frontier') {
    try {
      if (typeof args.goal !== 'string' || !args.goal.trim()) return ok({ board: 'council', goals: await listGoals() })
      return ok({ board: 'council', ...(await goalFrontier(args.goal, typeof args.limit === 'number' ? args.limit : 15)) })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'whats_next') {
    try {
      const { readWhatsNext } = await import('@/lib/board/whats-next-db')
      const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
      return ok({ board: 'council', ...(await readWhatsNext(db, { by: text(args.by), lane: text(args.lane) })) })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'graph_doctor') {
    try {
      const { diagnose } = await import('@/lib/board/doctor')
      const pile = await listOpen(500)
      const report = await diagnose(db, { fix: args.fix === true, days: typeof args.days === 'number' ? args.days : undefined, cards: pile.questions.map((q) => q.id), answers: true })
      return ok({ board: 'council', ...report })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'graph_backfill') {
    try {
      return ok({ board: 'council', ...(await backfillEdges(db, { after: typeof args.after === 'string' ? args.after : undefined,
        take: typeof args.take === 'number' ? args.take : undefined,
        pass: args.pass === 'tickets' || args.pass === 'live' || args.pass === 'depends' ? args.pass : 'docs' })) })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'look_record_dry_run') {
    try { return ok(await lookRecordDryRun(db, { limit: typeof args.limit === 'number' ? args.limit : undefined })) }
    catch (e) { return bad(errText(e)) }
  }
  if (name === 'award_vibeulon') return awardVibeulonTool(args, who)
  if (name === 'log_move') return logMoveTool(args, who)
  if (name === 'bar_charge_dry_run') {
    if (typeof args.root !== 'string' || !args.root.trim()) return bad('bar_charge_dry_run needs root: the strand\'s root record id')
    try {
      return ok(await chargeDryRun(args.root.trim(), { agent: typeof args.agent === 'string' && args.agent.trim() ? args.agent.trim() : 'reading-agent',
        limit: typeof args.limit === 'number' ? args.limit : undefined }))
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'steer_ticket') return steerTool(args)
  if (name === 'amend_ticket') return amendTool(args, who)
  if (name === 'farm_world_change' || name === 'farm_world_read') return farmWorldTool(name, args, who)
  if (name === 'close_ticket') return closeTool(args)
  if (name === 'answer_row') return answerRowTool(args, who)
  if (name === 'read_answers') {
    const ids = Array.isArray(args.ids)
      ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
      : []
    if (ids.length === 0) return bad('read_answers needs ids: the question rows to look up')
    return ok({ board: 'council', answers: await readAnswers(ids) })
  }
  if (name === 'check_visible') {
    const ids = Array.isArray(args.ids)
      ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
      : []
    if (ids.length === 0) return bad('check_visible needs ids: the row ids just posted')
    return ok({ board: 'council', rows: await checkVisible(ids, isMember(who) ? memberScopeOf(who).campaigns : undefined) })
  }
  if (name === 'list_open') {
    const n = Number(args.limit)
    const lim = Number.isInteger(n) && n >= 1 ? Math.min(n, 200) : 50
    // A blank 500 here hides the whole pile: what waits on him, and what waits on a lane. Name the failure instead.
    try {
      return ok(await listOpen(lim, isMember(who) ? memberScopeOf(who) : undefined))
    } catch (e) {
      const detail = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      return ok({ board: 'council', asOf: new Date().toISOString(), totalQuestions: 0, questions: [], battleTurns: [], readyTickets: {}, failed: [{ read: 'list_open', detail }] })
    }
  }
  if (name === 'list_books') return ok(await listBooks())
  if (name === 'book_quests') {
    const r = await bookQuests(args)
    return 'error' in r ? bad(r.error + ('matches' in r && r.matches ? `: ${JSON.stringify(r.matches)}` : '')) : ok(r)
  }
  if (name === 'book_manifest' || name === 'book_read') {
    const r = name === 'book_manifest' ? await bookManifest(args) : await bookRead(args)
    return 'error' in r ? bad(String(r.error)) : ok(r)
  }
  if (name === 'close_read') return ok(await closeRead(db, typeof args.date === 'string' ? args.date : undefined))
  if (name === 'close_say') {
    if (typeof args.say !== 'string' || !args.say.trim()) return bad('close_say needs say: what he replies at this step')
    return ok(await closeSay(db, args.say, typeof args.date === 'string' ? args.date : undefined))
  }
  if (PLAY_TOOL_NAMES.has(name)) {
    // A native BAR is the owner's own. Only a full-scope player OAuth grant may reach it; shared Council tokens,
    // read-only grants and lane tokens are refused before anything is read or written.
    if (who.via !== 'oauth' || !who.playerId || who.scope !== SCOPE || isMember(who))
      return bad(`${name} needs a signed-in player with full player OAuth; shared Council tokens and read-only tokens cannot access private player state.`)
    if (!privatePlayAuthConfigured())
      return bad('Private play is unavailable until independent OAuth and player-session signing settings are configured.')
    if (!/^[a-fA-F0-9]{64}$/.test(process.env.MCP_PRIVATE_BAR_KEY ?? ''))
      return bad('Private BAR encryption is not configured.')
    const game = typeof args.game === 'string' ? args.game.trim() : ''
    const { GAME_ID } = await import('@/lib/cultivation/chat/play')
    if (!GAME_ID.test(game)) return bad('game needs a name of lowercase letters, digits and dashes, up to 48, e.g. `dinner`')
    const play = await import('@/lib/cultivation/chat/store')
    const { playerForPlay } = await import('@/lib/mcp/private-play-tools')
    const { playsForCharacter } = await import('@/lib/mcp/council-route-core-b')
    const player = await playerForPlay(name, who.playerId, args, id => playsForCharacter(args, who, id))
    if (!player.ok) return bad(player.why)
    const playerId = player.playerId
    const card = (a: Parameters<typeof playCardView>[0]): ToolResult => {
      const view = playCardView(a)
      return {
        content: [text(a), { type: 'text', text: `Open this card on the board: ${view.link}` }],
        isError: !!a.refused,
        structuredContent: view as unknown as Record<string, unknown>,
        _meta: { ui: { resourceUri: PLAY_CARD_URI } },
      }
    }
    if (name === 'play_read') {
      if (args.round !== undefined && (typeof args.round !== 'number' || !Number.isSafeInteger(args.round) || args.round < 1))
        return bad('round needs a positive integer native BAR round.')
      const a = await play.playReadStored(db, playerId, game, typeof args.text === 'string' ? args.text : undefined,
        typeof args.round === 'number' ? args.round : undefined)
      return card(a)
    }
    if (name === 'play_record_reading') {
      if (typeof args.digest !== 'string' || (args.when !== 'before' && args.when !== 'after'))
        return bad('play_record_reading needs digest and when: before or after')
      const a = await play.recordPlayReading(db, playerId, game, args.digest.trim(), args.when, args.reading)
      return { content: [text(a)], isError: !!a.refused }
    }
    if (typeof args.say !== 'string') return bad('play_say needs say: the number of a move play_read offered')
    if (typeof args.digest !== 'string') return bad('play_say needs digest: the state the player saw, from play_read')
    const a = await play.playSayStored(db, playerId, game, args.say, args.digest.trim(), {
      by: authorStamp(who, byOf(args)),
      ...(typeof args.sourceSeedId === 'string' ? { sourceSeedId: args.sourceSeedId } : {}),
      ...(typeof args.goalId === 'string' && args.goalId.trim() ? { goalId: args.goalId.trim() } : {}),
      ...(typeof args.campaignId === 'string' && args.campaignId.trim() ? { campaignId: args.campaignId.trim() } : {}),
    })
    return card(a)
  }
  if (name === 'pipeline_status') return pipelineStatusTool(args)
  if (name === 'pipeline_next') return pipelineNextTool(args)
  if (name === 'loop_checks') return loopChecks(args)
  if (name === 'asset_brief') return assetBriefTool(args)
  if (name === 'asset_verify') return assetVerify(args)
  if (name === 'canon_lookup') return canonLookup(args)
  if (name === 'ontology_profile') return ontologyProfileTool(args)
  if (name === 'mechanic_eval') return mechanicEval(args)
  if (name === 'faces_lens') return facesLens(args, who)
  if (name === 'shaman_intake') return shamanIntake(args)
  if (name === 'get_bar_cultivation_contract') return ok(getContract())
  if (name === 'list_applicable_bar_moves') {
    const r = listApplicableMoves(args)
    return 'error' in r ? bad(r.error as string) : ok(r)
  }
  if (name === 'get_cultivation_fixture') return ok(getFixture())
  // The character manufacturing's three: the parts a character is built from, one part's own sheet, and one composition.
  if (name === 'list_sprite_parts' || name === 'read_sprite_part' || name === 'compose_sprite')
    return (await callSpriteTool(name, args)) ?? bad(`unknown tool: ${name}`)
  if (name.startsWith('ledger_')) return (await callLedgerMcpTool(name, args, who.via === 'council-token')) ?? bad(`unknown tool: ${name}`)
  if (
    name === 'query_custom_bars' ||
    name === 'attach_private_bar_photo' ||
    name === 'satchel_insight_grant' ||
    name === 'create_custom_bar' ||
    name === 'propose_bar_cross_link' ||
    name === 'import_custom_bar'
  )
    return who.via === 'lane-token' ? bad('custom BAR tools are not open to a lane token') : (await callCustomBarMcpTool(name, args, who)) ?? bad(`unknown tool: ${name}`)
  if (name === 'list_assets' || name === 'resolve_asset' || name === 'register_asset' || name === 'instantiate_environment')
    return (await callAssetFoundryTool(name, args, authorStamp(who, byOf(args)))) ?? bad(`unknown tool: ${name}`)
  if (name === 'blockbench_check' || name === 'blockbench_register')
    return (await callBlockbenchTool(name, args, authorStamp(who, byOf(args)))) ?? bad(`unknown tool: ${name}`)
  if (BAR_QUERY_TOOL_NAMES.includes(name)) {
    // A council key reads as the agent; an OAuth sign-in reads as that player, so a private BAR never crosses accounts.
    const viewer = who.via === 'oauth' ? { kind: 'player' as const, playerId: who.playerId } : { kind: 'agent' as const }
    const deps = {
      customBar: db.customBar, $queryRaw: db.$queryRaw.bind(db),
      latestBody: async (docId: string) => {
        const d = await latestDoc('council', 'records', docId) as Record<string, unknown> | null
        return d ? { body: typeof d.body === 'string' ? d.body : null, title: null, path: null, kind: null, status: null } : null
      },
    } as unknown as BarQueryDeps
    const r = await callBarQueryTool(name, args, viewer, deps)
    return r.ok ? ok(r.value) : bad(r.error)
  }
  if (name.startsWith('foundry_file_')) return (await callFoundryFileTool(name, args)) ?? bad(`unknown tool: ${name}`)
  if (name.startsWith('greybox_')) return (await callFoundryTool(name, args)) ?? bad(`unknown tool: ${name}`)
  if (name === 'put_live_files') return isWorldSteward(who) && who.via === 'oauth'
    ? putLiveFiles({ ...args, by: `steward:${who.playerId}` }, { steward: true })
    : putLiveFiles(args)
  if (name === 'steward_world') {
    // A local admin can manage only their own world; the global owner may still open an unclaimed gift world.
    const grantedBy = who.via === 'oauth' ? `player:${who.playerId}` : who.via
    const exists = async (world: string) => Object.keys((await listLiveFiles(world)).files ?? {}).length > 0
    const world = typeof args.world === 'string' ? args.world.trim() : ''
    if (isWorldSteward(who) && !stewardWorldsOf(who).includes(world)) return bad(`${world} is outside your worlds`)
    // A steward of a world nobody owns yet could hand the whole world to anyone. Giving a world away is the global owner's.
    if (args.owner === true && isWorldSteward(who)) return bad(`only the Council's owner can make an owner link; a steward of ${world} can invite other stewards`)
    if (args.invite === true) {
      // A world that holds a gift and has no owner is there to be given, so the owner's link gives it. A client with an
      // older tool list drops `owner` without a word, and its gift links came out as steward links (2027-01-01).
      const gives = args.owner === undefined && !isWorldSteward(who) && (await giftOf(world)) !== null && (await worldGrantView(world)).owner === null
      const r = await createInvite(gives ? { ...args, owner: true } : args, grantedBy, exists)
      if (!r.ok) return bad(r.error)
      return ok({ board: 'council', world, link: `${publicOrigin()}/steward/claim/${world}?t=${r.token}`, invite: r.invite,
        note: `This link is shown once. The first person who signs in through it becomes the ${r.invite.role === 'owner' ? 'owner' : 'steward'} of this world, then it stops working.` })
    }
    if (typeof args.cancel === 'string' && args.cancel.trim()) {
      const r = await cancelInvite(world, args.cancel.trim(), grantedBy)
      return r.ok ? ok({ board: 'council', world, invite: r.invite }) : bad(r.error)
    }
    if (args.player === undefined && args.email === undefined) return ok({ board: 'council', ...(await worldGrantView(world)) })
    const r = await stewardWorld(args, grantedBy, exists)
    if (!r.ok) return bad(r.error)
    return ok({ board: 'council', world: r.doc.world, owner: r.doc.owner ?? null, changed: r.changed, stewards: r.doc.stewards, invites: (r.doc.invites ?? []).map(inviteView),
      reaches: 'World-local live-file tools and steward_world for this world only, on the steward\'s own newcomer or member connection. No global Council access opens.' })
  }
  if (name === 'put_content') return putContentTool(args)
  if (name === 'post_ticket') return postTicketTool(args, who)
  if (name === 'post_feedback') return postFeedbackTool(args, who, isMember(who) && who.via === 'oauth' ? who.playerId : undefined)
  if (name === 'lane_availability' || name === 'practice_check' || name.startsWith('chatgpt_') || name.startsWith('claude_team_') || name.startsWith('gemini_')) return chatgptTool(name, args, who)
  if (name === 'read_live_file') return readLiveFileTool(args)
  if (name === 'resolve_reference') return resolveReferenceTool(args)
  if (name === 'list_live_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try {
      const listed = await listLiveFiles(game)
      // A steward sees their own world's files, not the names of every other world.
      if (isWorldSteward(who)) { const { games: _all, ...own } = listed as { games?: unknown } & Record<string, unknown>; return ok(own) }
      return ok(listed)
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_live_file') return revertLiveFileTool(isWorldSteward(who) && who.via === 'oauth' ? { ...args, by: `steward:${who.playerId}` } : args)
  if (name === 'remove_live_file') return removeLiveFileTool(args)
  if (name === 'open_upload') return openUpload(args)
  if (name === 'put_kit_files') return putKitFiles(args)
  if (name === 'read_kit_file') return readKitFileTool(args)
  if (name === 'list_kit_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try { return ok(await listKitFiles(game)) } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_kit_file') return revertKitFileTool(args)
  if (name === 'remove_kit_file') return removeKitFileTool(args)
  if (name === 'orientation_status') return callOrientationStatus(args, who)
  if (name === 'orientation_walk') return callOrientationWalk(args, who)
  if (name === 'computer_status') return callComputerStatus(args, who)
  if (name === 'mark_weed') return callMarkWeed(args, who, {
    write: async (doc, source) => sessionWriteGoverned(db, [doc], false, undefined, undefined, source),
  })
  if (name === 'whoami') {
    return ok({
      board: 'council',
      server: SERVER_NAME,
      version: serverVersion(),
      endpoint: '/api/mcp',
      store: 'bars-engine',
      signedInVia: who.via,
      ...(who.via === 'oauth' ? {
        player: who.playerId, client: who.clientId, scope: who.scope, access: who.access,
        ...(who.memberRole ? { councilRole: who.memberRole } : {}),
      } : {}),
      // The client's hash is what CHATGPT_LANE_CLIENT_SHA256 / CLAUDE_TEAM_LANE_CLIENT_SHA256 / GEMINI_LANE_CLIENT_SHA256 holds, so a session can read the
      // values that would allowlist it. The client id itself is shown above only to the caller that holds it.
      ...(who.via === 'oauth' ? { clientSha256: (await import('@/lib/work/chatgpt-lane')).clientSha256(who.clientId) } : {}),
      // Lane authority is the allowlist, not the client's own name: an OAuth connector that is on no lane's list reads null.
      workLane: await (async () => {
        if (isMember(who)) return null
        const L = await import('@/lib/work/chatgpt-lane')
        const grant = L.workLaneGrant(who)
        return grant ? { lane: grant.lane, capabilities: L.CHATGPT_CAPABILITIES } : null
      })(),
      deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
      tools: toolsFor(who).map((t) => t.name),
      ifYouLackOne: 'A tool named here that you cannot call shipped after this chat read its list, and looking again may not bring it. New fields '
        + 'on a tool you hold do arrive. For a big file, put_kit_files and put_live_files take {path, sha, size} and answer the upload slip. '
        + 'For a job only the new tool does, hand it to a new chat now.',
      protocols: [...MODERN_VERSIONS, ...PROTOCOL_VERSIONS],
      skills: [...SERVED],
    })
  }
  return bad(`unknown tool: ${name}`)
}

/**
 * The look card's tools and the confirm before remove_live_file (src/lib/board/look-app/look.ts). They answer whole
 * results: structuredContent and _meta for the card, or a 2026-07-28 input_required result for an elicitation.
 * The request state is signed with the council key, which refused() has already checked is set.
 */
async function lookTool(name: string, args: Record<string, unknown>, params: Record<string, unknown>, who: Principal): Promise<AppResult | null> {
  const secret = process.env.COUNCIL_MENU_TOKEN ?? ''
  if (name === 'show_look') return showLook(args, who, secret, { alone: isMember(who) })
  if (name === 'answer_look') return answerLook(args, who, secret)
  if (name === 'fold_look') return foldLook(args)
  if (name === 'decision_queue') return decisionQueue(args)
  if (name === 'deal_deck') return dealDeck(args, who, secret)
  if (name === 'ask_look') return askLook(args, params, secret)
  if (name === 'remove_live_file') return confirmRemove(args, params, secret)
  return null
}

/**
 * OPTIONS for a browser: the in-game feedback note window (public/feedback/council-feedback.js) runs on /live pages,
 * which are served with `sandbox allow-scripts` (an opaque origin), so its tools/call is a cross-origin POST.
 */
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MCP_CORS_HEADERS })
}

/** Every JSON-RPC answer carries the CORS headers, so a browser can read a result or a 401 body (src/lib/mcp/cors.ts). */
export async function POST(req: NextRequest) {
  const res = await postRpc(req)
  for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) res.headers.set(k, v)
  return res
}

/** Put the waiting notes in a tool's JSON answer. An answer that is not JSON, or a failed read, is left as it was. */
async function addNotes(result: ToolResult, read: (answer: Record<string, unknown>) => Promise<unknown>) {
  const first = result.content[0]
  if (first?.type !== 'text') return
  try {
    const answer = JSON.parse(first.text) as unknown
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return
    const left = await read(answer as Record<string, unknown>)
    if (left) first.text = JSON.stringify({ leftForYou: left, ...answer })
  } catch { /* the call landed; its answer stands */ }
}

/**
 * @route POST /api/mcp
 * @entity SYSTEM
 * @description The Council Board's MCP server, Streamable HTTP with JSON answers: post_rows, read_rows, put_picture,
 *   find_records, read_picture, list_pictures, post_board_docs, read_answers, list_open, check_visible, list_tickets, post_ticket, steer_ticket, amend_ticket, close_ticket, put_content,
 *   close_read, close_say, play_read, play_say, play_record_reading (the private native BAR core loop played in chat), farm_world_change, farm_world_read, whoami, the look card (show_look, answer_look, ask_look; resources/read draws it), the live game files (put_live_files, read_live_file,
 *   list_live_files, revert_live_file, remove_live_file), and the pipeline door's nine (pipeline_status, pipeline_next, loop_checks,
 *   asset_brief, asset_verify, canon_lookup, ontology_profile, mechanic_eval, faces_lens), shaman_intake, and the
 *   library's quests and books, read only (list_books, book_quests, book_manifest, book_read), and the character manufacturing's three (list_sprite_parts,
 *   read_sprite_part, compose_sprite)
 * @permissions COUNCIL_MENU_TOKEN, as Authorization: Bearer <key>, a bare header or ?token=
 * @energyCost 0 (the board's store, no model call)
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store), BAR (a row is a unit of the council's record)
 * @example POST /api/mcp {"jsonrpc":"2.0","id":1,"method":"tools/list"}
 * @agentDiscoverable false
 */
async function postRpc(req: NextRequest) {
  const who = await authenticate(req)
  if (who instanceof NextResponse) return who

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return rpcError(null, -32700, 'Parse error: the body is not JSON')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return rpcError(null, -32600, 'Invalid Request: one JSON-RPC message, not a batch')

  const message = body as Record<string, unknown>
  const rawId = message.id
  const id: RpcId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null
  const rawMethod = message.method
  const method = typeof rawMethod === 'string' ? rawMethod : ''
  const params = message.params && typeof message.params === 'object' && !Array.isArray(message.params)
    ? (message.params as Record<string, unknown>)
    : {}

  // A 2026-07-28 request names its version in params._meta and the MCP-Protocol-Version header; a newer client
  // opened with `initialize` and sends neither in the body. One endpoint serves both eras.
  const meta = params._meta && typeof params._meta === 'object' ? (params._meta as Record<string, unknown>) : {}
  const bodyVersion = typeof meta[META_VERSION] === 'string' ? (meta[META_VERSION] as string) : ''
  const headerVersion = req.headers.get('mcp-protocol-version') ?? ''
  const modern = bodyVersion !== ''
  if (modern) {
    if (headerVersion && headerVersion !== bodyVersion)
      return rpcError(id, -32020, 'MCP-Protocol-Version header does not match _meta protocolVersion', 400)
    if (!MODERN_VERSIONS.includes(bodyVersion))
      return rpcError(id, -32022, 'Unsupported protocol version', 400,
        { supported: [...MODERN_VERSIONS, ...PROTOCOL_VERSIONS], requested: bodyVersion })
    const headerMethod = req.headers.get('mcp-method')
    if (headerMethod && headerMethod !== method)
      return rpcError(id, -32020, 'Mcp-Method header does not match the method', 400)
  }
  // 2026-07-28 answers a lookup miss and an unknown method with an HTTP status too; older clients read only the body.
  const missing = modern ? 400 : 200

  const skills = await skillsMethod(id, method, params, missing)
  if (skills) return skills

  switch (method) {
    case 'server/discover':
      return rpcResult(id, {
        supportedVersions: [...MODERN_VERSIONS, ...PROTOCOL_VERSIONS],
        capabilities: CAPABILITIES,
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: SERVER_NAME, title: 'Council Board', version: serverVersion() } },
        instructions: INSTRUCTIONS,
        ...CACHE,
      })
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0]
      return rpcResult(id, {
        protocolVersion,
        capabilities: CAPABILITIES,
        serverInfo: { name: SERVER_NAME, title: 'Council Board', version: serverVersion() },
        instructions: INSTRUCTIONS,
      })
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return new NextResponse(null, { status: 202, headers: NO_STORE })
    case 'ping': // removed in 2026-07-28; kept for older clients
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: toolsFor(who), cacheScope: 'private', ttlMs: 0 })
    case 'tools/call': {
      const rawName = params.name
      const name = typeof rawName === 'string' ? rawName : ''
      const sent = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {}
      if (!name) return rpcError(id, -32602, 'tools/call needs the tool name', missing)
      // Enforced before any handler runs, the look card's included: a read-only grant reaches the read tools only.
      const resolvedName = LEGACY_TOOL_NAMES[name] ?? name
      // A chat holding an older tool list may send an array or object field as text: read it here, for every tool.
      const old = readOldForm(sent, publishedTypesOf(resolvedName))
      const args = old.args
      if (!toolAllowedForWho(who, resolvedName))
        return NextResponse.json(
          { jsonrpc: '2.0', id, error: { code: -32003, message: who.via === 'lane-token'
            ? `${name} is not open to a lane token; a lane token calls the work loop tools for its own lane and read tools only`
            : isNewcomerGrant(who)
              ? `${name} is not open to a newcomer connection (scope ${SCOPE_NEWCOMER}); it reaches whoami, create_custom_bar and the orientation tools; finishing orientation opens the Commons computer (computer_status says what is left)`
            : isMember(who)
              ? `${name} is not open to your Council role`
              : `${name} writes to the board; this connection is read-only (scope ${SCOPE_READ})` } },
          { status: 403, headers: { ...NO_STORE, 'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${isMember(who) ? SCOPE_READ : SCOPE}", resource_metadata="${resourceMetadataUrl()}"` } },
        )
      if (isMember(who) && privateReferenceRefused(resolvedName, args))
        return rpcError(id, -32003, 'Private references and owner-only files are not available to invited members.', 403)
      const outside = await memberScopeRefusal(resolvedName, args, who)
      if (outside) return rpcResult(id, { ...bad(outside) })
      // A world steward's live-store call stays inside the world they steward, and is not Wendell's ticketed work, so
      // the work loop gate does not read it (world-stewards.ts).
      const stewardCall = isWorldSteward(who) && STEWARD_TOOLS.includes(resolvedName)
      if (stewardCall) {
        const why = stewardRefusal(resolvedName, args, stewardWorldsOf(who))
        if (why) return rpcResult(id, { ...bad(why) })
      }
      const gate = stewardCall ? null : await workLoopGate({ name: resolvedName, args, db, actor: who.via === 'lane-token' ? `lane:${who.lane}` : who.via })
      if (gate) return rpcResult(id, withOldFormNote({ content: gate.content, isError: gate.isError }, old, serverVersion()))
      const look = await lookTool(name, args, params, who)
      if (look) return rpcResult(id, look)
      // Notes left upstream of what this call plays with (src/lib/work/notes.ts). Council callers only. A failed read never stops a call.
      const notes = !stewardCall && !isMember(who) && !isNewcomerGrant(who) ? await import('@/lib/work/notes') : null
      const wrong = notes ? await notes.takeAnswers(db, resolvedName, args) : null
      if (wrong) return rpcResult(id, withOldFormNote({ ...bad(wrong) }, old, serverVersion()))
      const stop = notes && resolvedName === 'put_live_files' ? await notes.stopToRead(db, args).catch(() => null) : null
      if (stop) return rpcResult(id, withOldFormNote({ content: [{ type: 'text' as const, text: JSON.stringify(stop) }], isError: true }, old, serverVersion()))
      const result = await callTool(name, args, who)
      if (notes && !result.isError) await addNotes(result, (answer) => notes.carry(db, resolvedName, args, answer))
      return rpcResult(id, withOldFormNote({
        content: result.content,
        isError: result.isError,
        ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}),
        ...(result._meta ? { _meta: result._meta } : {}),
      }, old, serverVersion()))
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method || '(none)'}`, modern ? 404 : 200)
  }
}

/**
 * @route GET /api/mcp
 * @entity SYSTEM
 * @description The MCP transport's GET, answered 405: this server answers a POST with JSON and opens no SSE stream
 * @permissions COUNCIL_MENU_TOKEN
 * @energyCost 0 (the board's store, no model call)
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store)
 * @example GET /api/mcp
 * @agentDiscoverable false
 */
export function GET() {
  return NextResponse.json(
    { error: 'POST only: this MCP server answers a POST with JSON and serves no SSE stream' },
    { status: 405, headers: { ...NO_STORE, Allow: 'POST' } },
  )
}

/**
 * @route DELETE /api/mcp
 * @entity SYSTEM
 * @description Answered 405: the server keeps no session to end (MCP 2026-07-28 removed sessions)
 * @permissions COUNCIL_MENU_TOKEN
 * @energyCost 0 (the board's store, no model call)
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store), BAR (a row is a unit of the council's record)
 * @example DELETE /api/mcp
 * @agentDiscoverable false
 */
export function DELETE() {
  return NextResponse.json(
    { error: 'POST only: this MCP server keeps no session' },
    { status: 405, headers: { ...NO_STORE, Allow: 'POST' } },
  )
}
