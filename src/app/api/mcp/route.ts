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
import { oauthConfigured, READ_ONLY_TOOLS, resourceMetadataUrl, SCOPE, SCOPE_READ, toolAllowedFor, verifyAccessToken } from '@/lib/mcp-oauth'
import { laneForWorkToken } from '@/lib/work/lanes'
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
import { backfillEdges, edgesAfterWrite, goalFrontier, listGoals, neighbours, writeEdges } from '@/lib/board/edges-db'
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

const SERVER_NAME = 'council-board'
const SERVER_VERSION = '1.11.0'
const MAX_LIVE_FILES = 50
/** 2026-07-28 is stateless: each request names its version in `_meta`. The older three still open with `initialize`. */
const MODERN_VERSIONS = ['2026-07-28']
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
const SKILLS_EXT = 'io.modelcontextprotocol/skills'
/** How long a client may cache the tool list, the skills and their files: one deploy changes them, so ten minutes. */
const CACHE = { ttlMs: 600_000, cacheScope: 'public' as const }
const NO_STORE = { 'Cache-Control': 'no-store' }
const MAX_ROWS = 100
const MAX_IDS = 50
const MAX_DOCS = 50
const DESIGN_FACES = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage']
const BOARD_DOC_COLLECTIONS = new Set(['lists', 'steps', 'contacts', 'shows', 'records'])

type RpcId = string | number | null
type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType: string; blob: string } }
type ToolResult = { content: ToolContent[]; isError: boolean }

const text = (value: unknown): ToolContent => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
})
const ok = (value: unknown): ToolResult => ({ content: [text(value)], isError: false })
const bad = (message: string): ToolResult => ({ content: [text(message)], isError: true })
const pictureContent = (bytes: Uint8Array, type: string): ToolContent =>
  ({ type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: type })
/** A model is not an image block: a client reads it as an embedded resource and saves the exact bytes. */
const modelContent = (bytes: Uint8Array, type: string, name: string): ToolContent =>
  ({ type: 'resource', resource: { uri: `council-model://${name}`, mimeType: type, blob: Buffer.from(bytes).toString('base64') } })

const STRAND = {
  type: 'string',
  description: "The strand's name, as council/loops/<strand>.json carries it, e.g. `hand-grip`.",
}

function strandOf(args: Record<string, unknown>): { strand: string } | { error: string } {
  const raw = args.strand
  const strand = typeof raw === 'string' ? raw.trim() : ''
  if (!strand) return { error: 'this tool needs strand: a strand name, e.g. `hand-grip`' }
  if (!/^[A-Za-z0-9._-]+$/.test(strand))
    return { error: `${strand}: a strand name is letters, digits, dot, dash or underscore` }
  return { strand }
}

/** The row's own fields, which `rowErrors` (src/lib/board/rows.ts) checks: `kind`, `pass`, `lane` and the list's. */
const ROW_DATA = {
  type: 'object',
  description: "One row: kind is its board list (positions, questions, terms, causes, battles); pass names the pass that "
    + 'posted it; lane names the environment that posted it; then the list\'s fields — a position needs faces and pos, a '
    + "question needs faces, q and options (each with v and label), a term needs term and plain, a cause needs desc and ontology (mark, alarm, ticket, record or lesson), a "
    + 'battle needs name and rounds. A row\'s id is its docId, never a field. An inline `data:image` picture in '
    + '`still`, `image_url`, `files[].src` or `examples[].src` is stored first and the row keeps its link.',
  additionalProperties: true,
}

const BOX_TOOLS = [
  {name:'box_capabilities',description:'Read approved Box execution capabilities.',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:true}},
  {name:'box_exec',description:'Submit an approved exact-revision isolated job: Python argv, or a registered job name (see box_capabilities) with a commit and idempotency key.',inputSchema:{type:'object',additionalProperties:false,properties:{job:{type:'string'},repository:{type:'string'},commit:{type:'string'},profile:{type:'string'},argv:{type:'array',items:{type:'string'}},cwd:{type:'string'},timeout:{type:'integer'},idempotencyKey:{type:'string'}},required:['commit','idempotencyKey']},annotations:{readOnlyHint:false}},
  ...GPU_TOOL_NAMES.map(name=>({name,description:'Remote GPU job lifecycle (mock provider only; spend needs a signed approval). See box_gpu_capabilities.',inputSchema:{type:'object',additionalProperties:true,properties:{}},annotations:{readOnlyHint:name==='box_gpu_capabilities'}})),
  ...['box_status','box_logs'].map(name=>({name,description:'Read your execution state and terminal receipt.',inputSchema:{type:'object',properties:{jobId:{type:'string'}},required:['jobId']},annotations:{readOnlyHint:true}})),
]

const TOOLS = [
  {
    name: 'post_rows',
    title: 'Post Council Board rows',
    description: 'Post rows to the Council Board, one document per row, lifting any inline picture to a stored link. '
      + 'The board shows them at its next load, and no pull request carries them. A row that fails the row rule or the '
      + 'picture gate is refused with its reason. A look replaces older looks by `supersedes`: a list of row ids (the old '
      + '`replaces` is read as the same thing). A look with no `supersedes` replaces the open looks of its strand (`<stem>-look-N`, '
      + 'lower N); `supersedes: []` posts a parallel look. The answer names each replaced look, his answer and note on it, and '
      + 'what to carry into the new look: carry them before you stop.',
    inputSchema: {
      type: 'object',
      properties: {
        docs: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_ROWS,
          description: 'The rows to post.',
          items: {
            type: 'object',
            properties: {
              docId: { type: 'string', description: "The row's id, e.g. `fnl-look-2`." },
              data: ROW_DATA,
            },
            required: ['docId', 'data'],
          },
        },
        dry: { type: 'boolean', description: 'true checks every row and writes nothing.' },
      },
      required: ['docs'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'read_rows',
    title: 'Read Council Board rows',
    description: 'Read board rows by id, as the store holds them. Use it after post_rows to see what landed.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', minItems: 1, maxItems: MAX_IDS, items: { type: 'string' }, description: 'The row ids to read.' },
        collection: { type: 'string', description: 'The collection to read, `rows` unless given.' },
      },
      required: ['ids'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'search_research',
    title: 'List or search Council research',
    description: 'Discover research by ordinary-language terms in titles, text, tags, strands and related concepts. Omit query to list. Read a result with read_rows, collection records.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', maxLength: 300 }, limit: { type: 'integer', minimum: 1, maximum: 50 }, offset: { type: 'integer', minimum: 0 } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_research_references',
    title: 'List research visual references',
    description: 'Read the attached visual references and models, with their provenance, hashes and approval, for a research '
      + 'record. Call read_picture with namespace private-reference for an image, or read_research_model for a GLB, with the '
      + 'reference ID as docId and the original SHA-256.',
    inputSchema: {
      type: 'object',
      properties: { researchId: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 }, offset: { type: 'integer', minimum: 0 } },
      required: ['researchId'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_research_model',
    title: 'Read a research 3D model',
    description: 'Answer one stored Foundry model as an embedded resource, so a client can manufacture from the original '
      + 'GLB instead of trusting a link. Read list_research_references for the model reference ID and its hash. A model is '
      + 'kept exactly as it arrived; a baseline is never the refined version.',
    inputSchema: {
      type: 'object',
      properties: {
        docId: { type: 'string', description: 'The model reference ID from list_research_references.' },
        sha: { type: 'string', description: 'The original SHA-256 the reference lists, or its published hash.' },
      },
      required: ['docId', 'sha'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'extract_aesthetic_bar',
    title: 'Extract candidate aesthetic BAR evidence',
    description: 'Extract a pinned Living Architecture 1A pilot BAR region. Returns provenance and native PNG evidence; no writes or approval.',
    inputSchema: {
      type: 'object',
      properties: { barId: { type: 'string', maxLength: 80 } },
      required: ['barId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'register_existing_bible_reference',
    title: 'Register an existing reviewed Bible original',
    description: 'Resolve one known Bible sheet from the pinned migration inventory. Defaults to dry run; false registers through the private Foundry evidence service. Requires Council write authority. No arbitrary source or approval arguments.',
    inputSchema: {
      type: 'object',
      properties: { sheetId: { type: 'string' }, dryRun: { type: 'boolean', default: true } },
      required: ['sheetId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'publish_research_image',
    title: 'Publish an authorized research image attachment',
    description: 'After the user authorizes publication, preserve one attached PNG, JPEG, GIF or WebP as a private Council '
      + 'visual reference linked to an existing research record. A GLB supplied the same way is preserved whole as a model '
      + 'reference, never re-encoded. Use the Council owner upload page when the host cannot supply the file.',
    _meta: { 'openai/fileParams': ['file'] },
    inputSchema: {
      type: 'object',
      properties: {
        file: {
          type: 'object',
          properties: { file_id: { type: 'string' }, download_url: { type: 'string' }, mime_type: { type: 'string' }, file_name: { type: 'string' } },
          required: ['file_id', 'download_url'],
        },
        researchId: { type: 'string' },
        title: { type: 'string' },
        source: { type: 'string', description: 'Original author or generation identifier and originating thread or work.' },
        classification: { type: 'string' },
        role: { type: 'string', enum: ['overview', 'detail', 'reference'] },
        approval: { type: 'string', enum: ['approved', 'candidate', 'unapproved'], description: 'The status the record gives it; the store never invents one.' },
        baseline: { type: 'boolean', description: 'True for the immutable pre-refinement specimen a later reference refines.' },
        derivedFrom: { type: 'string', description: 'The SHA-256 of the reference this one refines.' },
        overviewReferenceId: { type: 'string', description: 'Required for a detail. Use the overview reference ID for the same research.' },
        expectedOriginalSha: { type: 'string' },
        strands: { type: 'string', description: 'Comma-separated strand IDs.' },
        milestones: { type: 'string', description: 'Comma-separated milestone IDs.' },
        decisions: { type: 'string', description: 'Comma-separated decision IDs.' },
      },
      required: ['file', 'researchId', 'title', 'source', 'classification', 'role'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'find_records',
    title: 'Find board documents by words',
    description: 'Find documents when you do not hold the exact id: search a collection (`records` unless given) by words '
      + 'from the title, id, path or body, such as a title typed whole. Every word must match. Answers the id, title, kind, '
      + 'status, path and a short snippet for each hit, best first; read the whole document with read_rows and that id. '
      + 'Filter by kind or status, or give no query to list the newest. For research with tags, strands and visual '
      + 'references, use search_research.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words from the title, id, path or body, e.g. `foundry inheritance sit stand`.' },
        collection: { type: 'string', description: 'The collection to search, `records` unless given.' },
        kind: { type: 'string', description: 'Only documents of this kind, e.g. `research`.' },
        status: { type: 'string', description: 'Only documents with this status, e.g. `draft`.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Most hits to answer; 20 unless given.' },
        audit: { type: 'boolean', description: 'Also answer headsAudit: board_doc_heads rows against distinct documents in board_saves (missingHeads and orphanHeads should be 0).' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'put_picture',
    title: 'Store a board picture',
    description: 'Store one picture under its sha256 and answer the link the board serves it at: '
      + '`https://bars-engine.vercel.app/board/stills/sha/<sha256>.<ext>`, which the seal accepts. One picture per call, '
      + 'under 3 MB decoded, as png, jpeg, gif or webp.',
    inputSchema: {
      type: 'object',
      properties: {
        data: { type: 'string', description: 'The picture as base64, or as a data:image/...;base64 URI.' },
        type: { type: 'string', description: 'image/png, image/jpeg, image/gif or image/webp; read from a data URI when absent.' },
        round: { type: 'string', description: 'The stills round it belongs to, e.g. `2026-11-12-farm-build-1`.' },
        maker: { type: 'string', description: 'The thread or lane that made it.' },
        path: {
          type: 'string',
          description: 'Optional repo path under council/callsheets/stills/; a path holding /refs/ goes to the private refs '
            + 'namespace instead of /board/stills.',
        },
      },
      required: ['data'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'read_picture',
    title: 'See a board picture',
    description: 'Answer one stored picture as image content, so a client can look at the frame instead of trusting a '
      + 'link. Give `id` alone: any picture ID the store hands out (foundry-image-, foundry-file- or a board stills URL or '
      + 'sha). A picture over 3 MB comes back as a smaller WebP view with a note naming the original hash. The older forms, '
      + 'a sha256, or a row and field, still work. resolve_reference says what an ID is before you read it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Any picture ID: foundry-image-..., foundry-file-..., a stills URL or a still sha256.' },
        namespace: { type: 'string', enum: ['stills', 'private-reference'], description: 'Optional. Use private-reference for a Foundry receipt hash.' },
        sha: { type: 'string', description: 'The sha256, or the board URL that names it. Optional with a foundry ID.' },
        docId: { type: 'string', description: 'A row or step ID, or a foundry-image- or foundry-file- ID.' },
        field: { type: 'string', description: 'The field that holds it, e.g. `still`.' },
        collection: { type: 'string', description: '`rows` unless given.' },
        type: { type: 'string', description: 'The mime type, when the store does not hold one.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'resolve_reference',
    title: 'Say what a picture or file ID names',
    description: 'Take any ID or link the store hands out (foundry-image-, foundry-model-, foundry-file-, a board stills '
      + 'URL or sha256) and answer what it is: kind, title, research, hash, type, size, whether it is a picture, the '
      + 'links that reach it (public, owner download, Drive) and the exact tool call that answers its bytes. Use it '
      + 'before a handoff names a file, and whenever a read is refused.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ID or link to resolve.' } },
      required: ['id'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_pictures',
    title: 'List a round\'s pictures',
    description: 'List what the store holds for a round or for every round: sha, type, size and the link, from the art '
      + 'index and the content manifest.',
    inputSchema: {
      type: 'object',
      properties: {
        round: { type: 'string', description: 'The stills round, or nothing for every picture.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'post_board_docs',
    title: 'Write board documents',
    description: 'Write Your steps lists and steps, Outreach contacts and shows, and the council\'s records, through the '
      + 'same sessionWrite call as POST /api/board/session-writes. Rows stay with post_rows.',
    inputSchema: {
      type: 'object',
      properties: {
        docs: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_DOCS,
          items: {
            type: 'object',
            properties: {
              collection: { type: 'string', description: 'lists, steps, contacts, shows or records.' },
              docId: { type: 'string' },
              mode: { type: 'string', description: 'set writes the document whole; update merges onto the stored one.' },
              data: { type: 'object', additionalProperties: true },
            },
            required: ['collection', 'docId', 'data'],
          },
        },
        dry: { type: 'boolean' },
      },
      required: ['docs'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_tickets',
    title: 'List work tickets',
    description: 'List the work tickets the lanes hold (newest first, up to 100), so a client can find the id to steer. '
      + 'Filter by `lane` (claude, freebuff, deepai) and `state` (ready, claimed, held, done, failed), and by `query`, '
      + 'words every title must hold. When more match, `next` is the cursor to pass for the next page. read_ticket '
      + 'answers one ticket whole.',
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'string' }, state: { type: 'string' },
        query: { type: 'string', description: 'Words the title must hold, case ignored, e.g. `rain bell`.' },
        cursor: { type: 'string', description: 'The `next` a previous page answered.' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'capability_view',
    title: 'Skill-tree availability for the caller',
    description: 'Read-only. For the calling principal, each operation as discovered, authorized or mastered, and the reason an operation is refused. '
      + 'Grants nothing, counts nothing as mastery, returns no credential. Pass `discover: true` to list the upstream operations first (only when the caller holds the grant).',
    inputSchema: { type: 'object', properties: { discover: { type: 'boolean' } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'worker_health',
    title: 'Worker health per lane',
    description: 'Read-only. For each lane: heartbeat freshness, the host\'s reported disk, inodes and memory, worker occupancy, '
      + 'queue depth, and typed reasons it cannot take work. Unknown, stale and unavailable are never read as healthy. '
      + 'Pass `lane` and `equivalent` (lanes with the same capabilities and authorization) for a routing preflight that '
      + 'offers, and never applies, an alternative lane.',
    inputSchema: {
      type: 'object',
      properties: { lane: { type: 'string' }, equivalent: { type: 'array', items: { type: 'string' } }, attempts: { type: 'number' } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'pipeline_status',
    title: 'Where a strand stands',
    description: 'Answer a strand\'s callsheet, the stage it has signed, the spec kit it carries and the handoff for its '
      + 'agent, the open gaps the loop reports and the next gate, in 40 lines or fewer, each fact naming the file it came '
      + 'from.',
    inputSchema: {
      type: 'object',
      properties: { strand: STRAND },
      required: ['strand'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_answers',
    title: 'Read his answers',
    description: 'Read what Wendell answered for each board row, live from the store: state (answered, open or unknown id), '
      + 'his choice, the option label, his steer note, and when he saved it. Use it before saying anything waits on him.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', minItems: 1, maxItems: MAX_IDS, items: { type: 'string' }, description: 'The question row ids.' },
      },
      required: ['ids'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'answer_row',
    title: 'Save his answer from chat',
    description: 'Save the answer Wendell just gave in this chat to an open Council question row: one of the row\'s listed '
      + 'options (`choice`, its `v`), a steer note in his words, or both. It is stored as his board answer with '
      + '`via: chat:<client>`, and starts the same work a tap on the board starts (the ticket, the look group\'s carry, the '
      + 'pickup wake). Call it only with what he said in this conversation, after showing him the question and its '
      + 'options; never to answer on his behalf, from a recommendation, or from an earlier chat. Only his own sign-in '
      + 'saves: an agent token or another player is refused. It refuses an option the row does not list, a row he already '
      + 'answered and a settled row. `dry: true` checks and writes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The question row id, e.g. `pydantic-byte-checks-where-1`.' },
        choice: { type: 'string', description: 'The option he picked, by its `v` (e.g. `A`).' },
        steer: { type: 'string', maxLength: 2000, description: 'His note, in his words. Optional beside a choice.' },
        dry: { type: 'boolean', description: 'true checks the answer against the row and writes nothing.' },
      },
      required: ['id'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'pipeline_next',
    title: 'The next gate',
    description: 'Answer the one stage a strand moves to next: its gate and the command that runs it.',
    inputSchema: {
      type: 'object',
      properties: { strand: STRAND },
      required: ['strand'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'loop_checks',
    title: 'A strand\'s checks',
    description: 'Answer council/loops/<strand>.json\'s deft block: each check\'s id, his note quoted, the look it came '
      + 'from, what it reads, its bound, and whether it holds or only reports.',
    inputSchema: {
      type: 'object',
      properties: { strand: STRAND },
      required: ['strand'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'asset_brief',
    title: 'What one round owes',
    description: 'Answer the brief for a strand\'s round as markdown: the node type, the place\'s floors, the reference '
      + 'frames with his answers, the order the callsheet\'s NEXT steps give, the proof command and the emits list.',
    inputSchema: {
      type: 'object',
      properties: {
        strand: STRAND,
        node: { type: 'string', description: 'The node type, e.g. `hall`; the checks that meet it are named.' },
      },
      required: ['strand'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'check_visible',
    title: 'Check a row will show',
    description: 'For each row id, say whether the Council Board page will draw it and where (Open, Your eyes, a battle), '
      + 'or why not (answered, settled, wrong kind, superseded). It runs the same data merge and status rule as the page. '
      + 'Run it after post_rows: nobody may say a row is on the board without this answer.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', minItems: 1, maxItems: MAX_IDS, items: { type: 'string' }, description: 'The row ids just posted.' },
      },
      required: ['ids'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'asset_verify',
    title: 'Judge a round before it posts',
    description: 'Read the round\'s judge.json receipt and refuse a round whose receipt is missing, belongs to another '
      + 'strand, predates a check the loop runs now, or holds; a held round comes back with the failing check and his '
      + 'sentence. A clear round answers the judge line.',
    inputSchema: {
      type: 'object',
      properties: {
        strand: STRAND,
        round: { type: 'string', description: 'The round folder, e.g. `2026-11-09-cc-gate-look-13`.' },
      },
      required: ['strand', 'round'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_open',
    title: 'List what is open',
    description: 'List what waits: unanswered question rows (newest first), battles with an open turn, and the ready work '
      + 'tickets per lane with their brief and owner lane. Rows posted before the store kept them may be missing.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Most questions and battle turns to list; 50 unless given.' } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'canon_lookup',
    title: 'One canon block',
    description: 'Answer one canon/mechanics file, one rule in canon/play-canon.md, or one Gameplay Atlas entry by id: its '
      + 'rule, the words he is quoted saying, the ask that remains, the file:line it came from, the sha the store holds for '
      + 'that file and the commit it was pushed from (self-attested). Several atlas ids (up to 10) separated by commas '
      + 'answer as `blocks`, with the ones not found in `missing`. A file the store lacks is named, never answered as '
      + '"no such rule". The whole atlas is never sent.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: '`lading-seal`, a rule\'s title (e.g. `Hard magic`), an atlas id (e.g. `allocation-area-majority`), or up to 10 ids or mechanic names separated by commas.' } },
      required: ['name'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'steer_ticket',
    title: 'Steer a ticket to another lane',
    description: 'The same move as the harbour page\'s lantern drag (POST /api/work/:id/steer), written to the store at '
      + 'once: send a ready or held ticket to the lane `lane` (claude, freebuff, deepai, zo, calrunian, chatgpt, claude-team), or pass `hold` to hold it back, `breakdown` to turn a ticket into a campaign of five quests (Wake Up, Open Up, Clean Up, Grow Up, Show Up), each one tick of work, the next held until the one before is done, or `unbounce` to read why an auto-held ticket bounced and make the move that reason calls for (split, steer to the box, or breakdown; a wait, a step only he can take, or a stale ticket is reported and left held), or `split` to break a ticket that needs a picture into a concept ticket in the image lane (chatgpt) and this ticket kept as the build, held until the concept has pictures. A ticket that needs an image model is refused by every lane without one. '
      + 'A claimed ticket is its crew\'s and is refused, and so is a lane whose lamp is out: hold the ticket or send it '
      + 'to a lit lane.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        lane: { type: 'string', description: 'claude, freebuff, deepai, zo, calrunian, chatgpt, claude-team, hold, split, breakdown or unbounce. A steer to calrunian or chatgpt makes it the ticket\'s only lane; claude-team is claimed only by a session signed in to the allowlisted Claude Team identity.' } },
      required: ['id', 'lane'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'amend_ticket',
    title: 'Amend a ticket\'s contract',
    description: 'Repair the contract of a ready or held ticket in place (POST /api/work/:id/amend): set `repo`, `files`, `done` and/or `goal` '
      + 'without filing a new ticket. The ticket id, his ruling, the source, the title, the brief and the rows stay as they were; each change is '
      + 'logged in basis.amendments with who, when, why and the old and new values. A claimed, done or failed ticket is refused, and so is a bad '
      + 'repo (owner/name), an empty files list, a path that is absolute or has "..", or an unknown field. The same amendment twice changes nothing '
      + 'the second time (`changed: false`). The answer is read back from the store: the stored contract, what it still lacks and the history.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        repo: { type: 'string', description: 'owner/name, e.g. `johnair01/bars-engine`.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Repo-relative paths a lane may change.' },
        done: { type: 'string', description: 'One sentence a check can test, saying when the work is done.' },
        goal: { type: 'string', description: 'The goal it serves, a LensGoal id.' },
        reason: { type: 'string', description: 'Why the contract is being amended; kept in the audit entry.' },
        by: { type: 'string', description: 'The session amending it.' },
      },
      required: ['id'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'farm_world_change',
    title: 'Change a player\'s farm',
    description: 'Answer a player\'s capture by changing their farm. DATA changes apply at once and show on the next load: '
      + 'kind seed (a seed labeled with text, 60 characters, and an optional `line`, 280; it arrives as a sealed parcel on the farm shelf that the player opens into their satchel and then plants, so it takes no slot; `sign` is accepted as the same thing), note (text, 280) or object (object: lantern, bench, stone, flowers '
      + 'or scarecrow, with optional text) on a slot 0 to 153 (a seed needs no slot). Anything that changes how the farm plays (mana, costs, '
      + 'growing days, the land\'s shape, a new act, a new object) is a RULE: it is refused, kept on the player\'s farm '
      + 'as a not-yet with its reason, and you bring it to Wendell as one board row. Send `ask` instead of `kind` to '
      + 'file a rule request. Pass `before`, an https link to a picture of the place as it was.',
    inputSchema: {
      type: 'object',
      properties: {
        playerId: { type: 'string', description: 'The player whose farm it is.' },
        captureId: { type: 'string', description: 'The capture (BAR or backlog item) this answers.' },
        slot: { type: 'integer', minimum: 0, maximum: 153 },
        kind: { type: 'string', description: 'seed, note or object.' },
        text: { type: 'string' },
        line: { type: 'string', description: 'A seed only: one line of words for the parcel card, 280 characters.' },
        object: { type: 'string', description: 'lantern, bench, stone, flowers or scarecrow.' },
        before: { type: 'string', description: 'https link to the before picture.' },
        ask: { type: 'string', description: 'A rule-level request, in words, to keep as a not-yet.' },
        lane: { type: 'string', description: 'The environment that made the change, e.g. claude-code.' },
      },
      required: ['playerId', 'captureId'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'farm_world_read',
    title: 'Read a player\'s farm world',
    description: 'Read what agents have changed on a player\'s farm: every change with its status and pictures, the '
      + 'not-yets waiting on a rule decision, and the log. Pass `after` with `changeId` to attach the after picture, or '
      + '`revert` with `changeId` to take a change back.',
    inputSchema: {
      type: 'object',
      properties: {
        playerId: { type: 'string' },
        changeId: { type: 'string' },
        after: { type: 'string', description: 'https link to the after picture; needs changeId.' },
        revert: { type: 'boolean', description: 'true takes the change back; needs changeId.' },
        lane: { type: 'string' },
      },
      required: ['playerId'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'close_ticket',
    title: 'Close a ticket whose work is done',
    description: 'The council\'s close move (POST /api/work/:id/close), written to the store at once: shut a held, failed, '
      + 'ready or claimed ticket whose work is already done, which a claim\'s `done` refuses. `result` is the pull request '
      + 'link, the look row, or one line saying no code was needed; a pull request link is kept as the ticket\'s draft. '
      + 'Use it as the last step of any work that answered a ticket, however the work was picked up. A done ticket is left alone.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        result: { type: 'string', description: 'The pull request link, the look row, or one line saying no code was needed.' },
        pictures: { type: 'array', items: { type: 'string' }, description: 'Closing a concept-art ticket: the picture ids it produced. They are written onto the build ticket waiting on it, which is how a concept drawn outside the chatgpt lane releases its build.' } },
      required: ['id', 'result'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'put_content',
    title: 'Push callsheets, loops, spec kits and ledger files',
    description: 'What board/push_content.py does for named files, with no shell: store each file in the board content '
      + 'store and point its repo path at the hash, so pipeline_status and the other pipeline tools read it. The paths are '
      + 'the script\'s own allow list (callsheets, loops, ledger, mechanics, faces.yaml and the rest), and a quest\'s spec '
      + 'kit at .specify/specs/<strand>/spec.md (plan.md, tasks.md, handoff.md and the rest), whose Signed lines '
      + 'pipeline_status counts '
      + 'beside the callsheet\'s, so a quest moves through spec with no push to the repo; the two board pages '
      + 'and any other path are refused. Each answer is written, same or refused, and a written one names the sha it '
      + 'replaced, so a push can be undone by pushing the old text. It never removes a path. dry checks and writes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        files: {
          type: 'array', minItems: 1, maxItems: MAX_CONTENT_FILES,
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'The repo path, e.g. `council/callsheets/sect-battle.md` or `council/loops/sect-battle.json`.' },
              text: { type: 'string', description: 'The file as text.' },
              base64: { type: 'string', description: 'The file as base64, for a picture.' },
            },
            required: ['path'],
          },
        },
        by: { type: 'string', description: 'Who pushed it, e.g. a thread name.' },
        dry: { type: 'boolean', description: 'true checks every file and writes nothing.' },
      },
      required: ['files'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'post_ticket',
    title: 'Make a work ticket from a chat ruling',
    description: 'Write one work ticket, state ready, from a ruling Wendell gave in a chat or thread instead of on a board '
      + 'row. It is the record an answered row writes, with basis chat and his words, the source and the time kept on it. '
      + 'It shows with the other tickets (list_tickets, the harbour) and steer_ticket moves or holds it. A ticket with no '
      + 'ruling or no source is refused, and so is a second one with the same ruling, source and title. Give repo, files and '
      + 'done so every lane can work it; a ticket without them stays out of the Freebuff and DeepAI lanes.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What the ticket is, a few words.' },
        brief: { type: 'string', description: 'What the worker does, written as a `then` line is.' },
        ruling: { type: 'string', description: 'His words, quoted exactly.' },
        source: { type: 'string', description: 'Where he said it: the thread or chat and the message id.' },
        at: { type: 'string', description: 'When he said it, ISO 8601. Defaults to now.' },
        lanes: { type: 'array', items: { type: 'string' }, description: 'The lanes in order; default claude (Freebuff takes work only by a steer).' },
        by: { type: 'string', description: 'The session posting it.' },
        manifest: { type: 'array', description: 'Optional inheritance manifest: the existing artifacts the receiving worker must resolve before it works. Each {ref: records/<id>, digest: 64 hex, profile: record-json-v1 | body-utf8-v1, maxBytes, required, scope: [receiving worker names]}. Bound to the ticket with its digest in basis.manifestDigest; the worker resolves and receipts it.', items: { type: 'object' } },
        undertaking: { type: 'string', description: 'With a manifest: the undertaking it belongs to (name and parent ticket id).' },
        artifactType: { type: 'string', description: 'What the work manufactures, e.g. `player-encounter`. A governed type pins its required knowledge (sources, bindings, runtime evidence) to the ticket, and the ticket then finishes only through the inheritance gate.' },
        campaign: { type: 'string', description: 'With artifactType: the campaign, kept on the pin.' },
        quest: { type: 'string', description: 'With artifactType: the quest, kept on the pin.' },
        move: { type: 'string', description: 'With artifactType: the move, kept on the pin.' },
        repo: { type: 'string', description: 'The repo a lane works in, owner/name, e.g. `johnair01/bars-engine`.' },
        files: { type: 'array', items: { type: 'string' }, description: 'The paths a lane may change.' },
        done: { type: 'string', description: 'One sentence a check can test, saying when the work is done.' },
        goal: { type: 'string', description: 'The goal it serves, a LensGoal id such as `career-q1`.' },
        needs: { type: 'array', items: { type: 'string' }, description: 'What a lane must hold to start it. `["image"]` means the work is a drawing: it goes to the image lane (chatgpt) whatever `lanes` says, and Claude lanes cannot claim it. Left out, a title that names concept art, key art, a character sheet or style frames is read the same way; `[]` says it is not.' },
        build: { type: 'string', description: 'With concept art: the Claude build that follows, written as a `then` line. The ticket becomes two: this brief is the concept ticket (image lane), and the build is held behind it until the concept finishes with pictures.' },
        gate: { type: 'string', description: 'With build: `look` (default) holds the build for his approval of the pictures (unhold lifts it); `auto` readies it the moment the pictures exist.' },
      },
      required: ['title', 'brief', 'ruling', 'source'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'bar_alignment',
    title: 'Which campaign a BAR serves',
    description: 'Read a BAR record\'s campaign alignment back from the store: what it declares (aligned with a milestone, or '
      + 'unaligned with a reason), its parent chain up to the campaign, which declared links have a persisted edge, and campaigns '
      + 'its text names with no edge (text alone is not a link). New BAR records written through post_board_docs must declare '
      + '`alignment: {status:"aligned", campaign, parent?, milestone, secondary?:[{campaign, evidence}]}` or '
      + '`{status:"unaligned", reason}`; campaign, parent and evidence must be records the store holds. campaignId and parentId '
      + 'are accepted as the campaign and parent when they agree with alignment. An existing BAR rewritten without alignment is left alone.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The BAR record id.' } },
      required: ['id'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'graph_subgraph',
    title: 'Everything within N hops, as a typed graph',
    description: 'Answer every node and edge within `depth` hops of `root` (both directions; at most 4 hops and 500 nodes), '
      + 'optionally only along edge `kinds`, or with `export: true` the whole live graph. The answer is the JSON of the typed '
      + 'graph models\' Graph (src/lib/graph/models.py): node ids are `council:<kind>:<id>`. What the models cannot hold is '
      + 'listed in `omitted` rather than bent to fit (bar, report and person nodes; shown_in and held_by edges; a minted_by '
      + 'not from a vibeulon to a quest; a quest whose campaign the store does not name). A private node leaves only as a '
      + 'structural receipt: its id, kind, `attrs.redacted` and the sha256 of its stored body.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'A board node, e.g. `record:art-of-abundant-living-raise-awareness-campaign-003`, `ticket:cmx...`, or a bare row id.' },
        depth: { type: 'integer', minimum: 0, maximum: 4, description: 'Hops from the root; 2 unless given.' },
        kinds: { type: 'array', items: { type: 'string' }, description: 'Only walk these edge kinds, e.g. [`cites`, `serves`].' },
        export: { type: 'boolean', description: 'true answers the whole live graph instead (root and depth are ignored).' },
        limit: { type: 'integer', minimum: 1, maximum: 20000, description: 'With export: most edges; 5000 unless given.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'graph_neighbors',
    title: 'What a node links to',
    description: 'Answer the live links of one node: what it names (out) and what names it (in). A node is typed: '
      + '`row:<id>` (a bare id reads as a row), `ticket:<id>`, `goal:<id>`, `record:<id>`, `vibeulon:<id>`, '
      + '`person:<player id>`, `pr:owner/repo#n`. Kinds: blocks, serves, supersedes, answers, built_by, parent, posted_in, '
      + 'cites, inherits (record to the record it inherits), minted_by (vibeulon to the BAR that minted it), bought '
      + '(vibeulon to the work it bought) and held_by (vibeulon to the person who holds it; `person:<id>` direction in '
      + 'lists what that person holds). Rows make '
      + 'links from their `parent`, `blocks`, `supersedes`, `goal`, `pr`, `pass` and `links: [{to, kind}]` fields when '
      + 'posted. A `record:` node also answers `charge`: whether it counts as a BAR, the charge in its provenance and its '
      + 'vibeulons.',
    inputSchema: {
      type: 'object',
      properties: {
        node: { type: 'string', description: 'e.g. `fnl-look-2`, `ticket:cmw...`, `goal:career-q1`.' },
        direction: { type: 'string', enum: ['out', 'in', 'both'] },
        kind: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      required: ['node'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'frontier',
    title: 'What blocks a goal',
    description: 'Answer the open work that serves one of his goals or blocks something that does, ranked by how many '
      + 'open things each one unblocks, with its title and the ticket working it. Give `goal` as a LensGoal id or stable '
      + 'key; with no goal, answer his active goals so you can pick one. Restock and the morning goal pass read this '
      + 'before searching.',
    inputSchema: {
      type: 'object',
      properties: { goal: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 40 } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'graph_backfill',
    title: 'Write the links the store already implies',
    description: 'Write the links the store already implies, one pass per call so each fits the 60 s limit. `pass` is '
      + '"docs" (rows and records, the default), "tickets" or "live" (live games built by a record). Run each pass with no '
      + '`after`, then again with the `next` it answers as `after`, until next is null; then run the next pass. `take` sizes '
      + 'a page (docs 300, tickets and live 500 by default). A second run adds nothing.',
    inputSchema: { type: 'object', properties: {
      pass: { type: 'string', enum: ['docs', 'tickets', 'live'] }, after: { type: 'string' }, take: { type: 'integer', minimum: 1, maximum: 1000 } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'look_record_dry_run',
    title: 'Which record each old look serves (dry run)',
    description: 'Read every look row and propose, for each look that names no record, the research record (the BAR) it '
      + 'serves: from its own `record` field, a `record:<id>` its prose mentions, or a record another look of its strand '
      + 'serves. Only records that exist are proposed. Writes nothing; Wendell or a steward approves the list first.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 5000 } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'award_vibeulon',
    title: 'Report a felt shift on a piece of work, and award the vibeulon it mints',
    description: 'One call for a charge felt about a piece of work. Give the work (`record:<id>`, `ticket:<id>`, '
      + '`row:<id>`, `quest:<id>`, or a bare record id), the before and after readings (dissatisfaction and/or '
      + 'satisfaction as [before, after]) and the vector (full, or `channel`, or `from` and `to`: fear, anger, sadness, joy, '
      + 'neutrality). It answers a new BAR record that cites the work and holds the reported charge, and, when the shift '
      + 'mints under the standing rule (a real player\'s dissatisfaction dropping by more than 2, or satisfaction rising), '
      + 'one unvested vibeulon. The agent that did the work holds it (Wendell, 2026-12-16), linked `held_by` '
      + '`person:agent:<name>`: give `agent`, or it is read from the ticket\'s lane or the stamp on the record\'s first '
      + 'save. When no agent did the work, the player who felt the shift holds it (`person:<player id>`). The work itself is never '
      + 'rewritten. Dry by default. A live write (`dry: false`) is the board owner\'s own: it lands only when his own '
      + 'sign-in calls it; any other caller gets the dry run. The same report on the same work on the same day is the same '
      + 'award, so a repeat writes nothing new.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'The work the shift is about, e.g. `record:aesthetic-bar-ontology-001` or `ticket:cmx...`.' },
        dissatisfaction: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[before, after].' },
        satisfaction: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[before, after].' },
        vector: { type: 'string', description: 'e.g. `fear:dissatisfied->joy:satisfied`. Or give channel, or from and to.' },
        channel: { type: 'string', enum: ['fear', 'anger', 'sadness', 'joy', 'neutrality'] },
        from: { type: 'string', enum: ['fear', 'anger', 'sadness', 'joy', 'neutrality'] },
        to: { type: 'string', enum: ['fear', 'anger', 'sadness', 'joy', 'neutrality'] },
        note: { type: 'string', description: 'What happened, in the reporter\'s words. Kept as the award\'s text.' },
        agent: { type: 'string', description: 'The agent that did the work (a lane such as `claude` or `chatgpt`, or its name). It holds the vibeulon. Read from the work when left out.' },
        reporter: { type: 'string', description: 'The player who felt it, by player id. Defaults to the caller\'s own sign-in, else the board owner. Only used for a dry run; a live write is always the caller\'s own.' },
        dry: { type: 'boolean', description: 'Defaults to true. False writes, and only for the board owner\'s own sign-in.' },
        by: { type: 'string' },
      },
      required: ['target'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'log_move',
    title: 'Log the result of a basic move against a ticket',
    description: 'A Claude thread logs one basic move (wakeUp, openUp, cleanUp, growUp, showUp) and what it found or did, '
      + 'against the ticket it served. Writes a record on the council board that cites the ticket, held by the agent, and '
      + 'reads it back. A vibeulon is a real player\'s felt shift and only the board owner\'s own sign-in writes one, so a '
      + 'shift the thread wants awarded goes in `pendingAward` (the fields award_vibeulon takes); the owner awards it by '
      + 'calling award_vibeulon on the returned record. Dry by default. The same move, ticket and result on the same day is the same record. '
      + '(Wendell, 2026-12-18.)',
    inputSchema: {
      type: 'object',
      properties: {
        ticket: { type: 'string', description: 'The ticket id the move served.' },
        move: { type: 'string', enum: [...MOVES] },
        result: { type: 'string', description: 'What the move found or did.' },
        agent: { type: 'string', description: 'The agent logging it. Defaults to claude.' },
        pendingAward: { type: 'object', description: 'Optional felt shift for the owner to award: dissatisfaction or satisfaction as [before, after], and channel or vector.' },
        dry: { type: 'boolean', description: 'Defaults to true. False writes the record.' },
        by: { type: 'string' },
      },
      required: ['ticket', 'move', 'result'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'bar_charge_dry_run',
    title: 'Propose charges for a strand of BARs',
    description: 'Dry run, writes nothing. For a strand of research records (the root and every record that inherits it), '
      + 'answer what a reading agent would write into each record\'s provenance: a simulated Emotional Alchemy vector in '
      + '`provenance.charge` (a record counts as a BAR once it holds one), one unvested vibeulon, and the `inherits` links '
      + 'the graph would hold (only to ids that exist as records). A simulated charge gives no vibeulon value until a human '
      + 'reports satisfaction with the work. Wendell or a steward approves the list before anything is written.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'The strand\'s root record id, e.g. `aesthetic-bar-ontology-001`.' },
        agent: { type: 'string', description: 'Who is reading, as the charge will name its reporter.' },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
      required: ['root'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_ticket',
    title: 'Read one ticket whole',
    description: 'Answer one ticket as the lanes hold it: title, state, lane, its brief, its result, its basis (the rows it '
      + 'answers, steered, hold, bounce, concept, quest, needs, look, draft and his ruling where a chat ticket keeps one), '
      + 'its contract and what that lacks, and the links it makes in the graph. Use it before working, steering or '
      + 'closing a ticket whose title alone does not say what it asks.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The ticket id from list_tickets.' } }, required: ['id'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'inheritance_check',
    title: 'What inheritance a manufacture still lacks',
    description: 'Dry-run the inheritance gate: for a ticket (its pin), a live game or an artifactType, answer the pinned '
      + 'sources and the tiers a submission reaches (source retrieved, executable binding, runtime evidence, design-contract '
      + 'conformance, author qualification), with every missing prerequisite and what to do about it. Reading or citing a record passes nothing; '
      + 'the gate reads the published bytes itself. Writes nothing.',
    inputSchema: { type: 'object', properties: {
      ticketId: { type: 'string', description: 'A ticket whose pin to check against.' },
      game: { type: 'string', description: 'Or a live game slug, e.g. `wendell-gm-encounter-001`.' },
      artifactType: { type: 'string', description: 'Or an artifact type, e.g. `player-encounter`, `character`, `environment` or `ui-surface`.' },
      submission: { type: 'object', description: 'The inheritance submission the gate checks (inheritance_check shows what is missing first): {receiver: your lane, manifestDigest: the pin, sources: [{ref, digest: sha256 of the body you read}], bindings: [{requirement, target: live/<game>/<file> or uaf:<id>@<sha>, sha}], runtime: [{requirement, kind: browser-preflight | motion-frames, pictures: [put_picture sha256]}], artDirection: record id, contracts: [{requirement, contract: the design contract JSON, receipt: the box-signed conformance.json text}] for a character, environment or ui-surface, files: [<game>/<file> published]}.' },
      produced: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } } }, description: 'Files not yet published, to check before put_live_files; otherwise submission.files are read from the live store.' },
    } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'ticket_check',
    title: 'What a ticket lacks',
    description: 'Answer a ticket\'s contract (repo, files a lane may change, what done looks like, the goal it serves), '
      + 'what it lacks, and which lanes may take it meanwhile. Fill a gap by posting the missing lines in its brief or '
      + 'steering it to a lane that can finish it.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The ticket id from list_tickets.' } }, required: ['id'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'close_read',
    title: 'Read the evening close',
    description: 'Show the closing ritual for a date (today in Pacific time unless given), at the move it is on: the same text the board page draws, then what a reply may say. Starts the close from the day\'s work tickets if none exists.',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD; today if omitted.' } } },
    annotations: { readOnlyHint: false },
  },
  {
    name: 'close_say',
    title: 'Say one thing in the evening close',
    description: 'Apply one reply to the close: a sentence at the glass move, "p4 t3 w5" ratings, "win <id> <1-5>", three lines at the unpacking move, "keep <n>", "push <n>: <reason>", "lantern <n>", "next", "skip", "send <n>" at the lever. Returns the next screen. The lever sends one ticket to Zo per "send", and only after he says it.',
    inputSchema: { type: 'object', properties: { say: { type: 'string' }, date: { type: 'string' } }, required: ['say'] },
    annotations: { readOnlyHint: false },
  },
  {
    name: 'play_read',
    title: 'What can I do next in my BAR?',
    description: 'Play the core loop in chat. Answer a BAR\'s state and its next moves, numbered, as the exact `text` to show '
      + 'the player word for word. Pass the player\'s own words as `text` when they ask what is next: the server reads '
      + 'them with no model and says what it heard. Writes nothing. The same state gives the same bytes on every client. '
      + 'A BAR is private to the signed-in player: it needs their own grant, and no other player or board read sees it.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name: lowercase letters, digits and dashes, e.g. `dinner`.' },
        text: { type: 'string', description: 'Optional: what the player said, in their own words.' },
      },
      required: ['game'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'play_say',
    title: 'Pick a move in my BAR',
    description: 'Apply the player\'s pick: `say` is the number (or id) of a move play_read offered, with the player\'s '
      + 'words after it when the move asks a question, e.g. "2: a dinner for my neighbours". `digest` is the state the '
      + 'player saw. Show the answer\'s `text` word for word. A reply that names no offered move, or a stale digest, is '
      + 'refused with the list again and changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name.' },
        say: { type: 'string', description: 'The player\'s pick: a number from the list, then their words if asked.' },
        digest: { type: 'string', description: 'The digest from the answer the player saw.' },
      },
      required: ['game', 'say', 'digest'],
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: 'ontology_profile',
    title: 'What a task kind loads',
    description: 'Answer a load profile from ontology/manifest.yaml and the eleven design-ontology fields the stage owes. '
      + 'Ask for the profile first: it answers an index (each file with the sha and size the store holds), the revision '
      + '(repo and commit the council pushed from, self-attested) and a seal computed on each call: lit when every file '
      + 'the revision lists is in the store at its listed sha, dark, with the paths named, when not. To read text, name '
      + 'a file of the profile (or ontology/revision.json) as `path` and a `part`: one part is at most 16,384 bytes cut at '
      + 'a line, answered as part n of m with the file\'s sha. `sha` pins an older stored object. A path outside the '
      + 'profile is refused.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'e.g. `game_design` or `council_deliberation`.' },
        path: { type: 'string', description: 'A file the profile loads, or ontology/revision.json; reads one part of it.' },
        part: { type: 'integer', minimum: 1, description: 'Which part of the file, from 1; 1 unless given.' },
        sha: { type: 'string', description: 'Pin the read to an older stored object by its sha256.' },
        record: { type: 'string', description: 'The docId of an ontology record (kind `ontology`, filed with board/records_write.py from council/ontology/). Reads one part of it by `part`; `kind` is not needed.' },
      },
      required: [],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'mechanic_eval',
    title: 'A mechanic\'s arithmetic',
    description: 'Evaluate one canon/mechanics file at a state and show its arithmetic: each fader\'s value, its bounds, '
      + 'and whether the words it says appear in the feel line it names. The same two checks the tuning bench runs.',
    inputSchema: {
      type: 'object',
      properties: {
        mechanic: { type: 'string', description: 'The file\'s name, e.g. `lading-seal`.' },
        state: { type: 'object', additionalProperties: true, description: 'Fader key to number, e.g. {"press": 0.5}.' },
      },
      required: ['mechanic'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'faces_lens',
    title: 'The six lenses on a strand',
    description: 'Answer each face\'s lens, its standing test and the lessons whose own words bear on the strand, quoted '
      + 'from council/faces.yaml.',
    inputSchema: {
      type: 'object',
      properties: { strand: STRAND },
      required: ['strand'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_bar_cultivation_contract',
    title: 'The shared BAR cultivation contract',
    description: 'Answer the shared BAR cultivation contract: the six unpacking questions, the five elements with their '
      + 'satisfied and dissatisfied names, the emotional logic of each, the six reservations, the operations (plant, tend, '
      + 'choose a move, practice, confirm), the four outcomes and the fifteen moves. Read only; no player data.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_applicable_bar_moves',
    title: 'Moves for what a player feels and wants',
    description: 'List the Emotional Alchemy moves that start in an element the player feels now and land in one they '
      + 'want, in the contract\'s order, with each move\'s practice question, and name the wanted elements no single move reaches.',
    inputSchema: {
      type: 'object',
      properties: {
        current: { type: 'array', items: { type: 'string' }, description: 'Elements felt now, e.g. ["metal","water","fire"].' },
        desired: { type: 'array', items: { type: 'string' }, description: 'Elements wanted, e.g. ["fire","wood"].' },
        learned: { type: 'array', items: { type: 'string' }, description: 'Optional: only these move ids.' },
      },
      required: ['current', 'desired'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_cultivation_fixture',
    title: 'The Workshop golden fixture',
    description: 'Answer the sanitized Workshop fixture: its events from planting to the player\'s confirm, and the '
      + 'public result for each of the four outcomes. Read only.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'shaman_intake',
    title: 'The Shaman reads a doubt',
    description: 'Give the doubt in the player\'s own words. The Shaman answers what is moving underneath it and one '
      + 'small step to take today. Deterministic, no model call.',
    inputSchema: {
      type: 'object',
      properties: { doubt: { type: 'string', description: 'The doubt in his or her own words, e.g. `I do not think I am capable of building the thing that I want`.' } },
      required: ['doubt'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'put_live_files',
    title: 'Publish live game files',
    description: 'Publish a game prototype\'s files so they are live at once at https://bars-engine.vercel.app/live/<game>/<file>, '
      + 'with no pull request, no lint and no build. Each file is text or base64. Each answer names the earlier version, '
      + 'which revert_live_file brings back. The page runs sandboxed: it cannot use a player\'s sign-in.',
    inputSchema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_LIVE_FILES,
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: '`<game>/<file>`, e.g. `lantern-walk/index.html` or `lantern-walk/js/walk.js`.' },
              text: { type: 'string', description: 'The file as text (html, js, css, json, tmj, md, svg).' },
              base64: { type: 'string', description: 'The file as base64, for pictures, models, sound and wasm.' },
            },
            required: ['path'],
          },
        },
        by: { type: 'string', description: 'Who published it, e.g. `box:deepseek` or a thread name. Kept with the version.' },
        inheritance: { type: 'object', description: 'For a governed game (an orientation or GM encounter) its canonical files publish only with the inheritance submission; `<game>/candidate/` is exploratory and needs none. The submission the gate checks (inheritance_check shows what is missing first): {receiver: your lane, manifestDigest: the pin, sources: [{ref, digest: sha256 of the body you read}], bindings: [{requirement, target: live/<game>/<file> or uaf:<id>@<sha>, sha}], runtime: [{requirement, kind: browser-preflight | motion-frames, pictures: [put_picture sha256]}], artDirection: record id, contracts: [{requirement, contract: the design contract JSON, receipt: the box-signed conformance.json text}] for a character, environment or ui-surface, files: [<game>/<file> published]}.' },
      },
      required: ['files'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'read_live_file',
    title: 'Read a live game file',
    description: 'Read one live game file as it is served now: text for text files, base64 otherwise, with its sha.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '`<game>/<file>`, e.g. `lantern-walk/index.html`.' } },
      required: ['path'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'list_live_files',
    title: 'List live game files',
    description: 'List the live games, or one game\'s files with each sha, size and time, and the earlier versions of each.',
    inputSchema: {
      type: 'object',
      properties: { game: { type: 'string', description: 'A game slug, e.g. `lantern-walk`. Leave out for every game.' } },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'revert_live_file',
    title: 'Revert a live game file',
    description: 'Point a live file back at one of its earlier versions (a sha list_live_files shows under history).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '`<game>/<file>`.' },
        sha: { type: 'string', description: 'The earlier version\'s sha256.' },
        by: { type: 'string', description: 'Who reverted it.' },
      },
      required: ['path', 'sha'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'remove_live_file',
    title: 'Remove a live game file',
    description: 'Stop serving a live file. Its versions stay, so revert_live_file brings it back.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '`<game>/<file>`.' } },
      required: ['path'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'put_kit_files',
    title: 'Add to a game\'s kit',
    description: 'Keep a game\'s source in its kit: the scripts, frames, maps and style files that build what put_live_files '
      + 'serves, so another person or agent can extend the game. Kit files are never served at /live; only these tools '
      + 'read them. Same paths and versions as live files, and a kit also takes py, ts, yaml, yml, toml, csv and sh. '
      + 'A game\'s kit holds a GUIDE.md that says how to work on it: read that first.',
    inputSchema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_LIVE_FILES,
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: '`<game>/<file>`, e.g. `sect-battle/dev/pix.py` or `sect-battle/frames/idle.png`.' },
              text: { type: 'string', description: 'The file as text (py, html, js, json, md, yaml and the like).' },
              base64: { type: 'string', description: 'The file as base64, for pictures, models and sound.' },
            },
            required: ['path'],
          },
        },
        by: { type: 'string', description: 'Who changed it, e.g. `box:deepseek` or a thread name. Kept with the version.' },
      },
      required: ['files'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_kit_files',
    title: 'List a game\'s kit',
    description: 'List the games that have a kit, or one game\'s kit files with each sha, size, time and who changed it, '
      + 'and the earlier versions of each. Start with the game\'s GUIDE.md.',
    inputSchema: {
      type: 'object',
      properties: { game: { type: 'string', description: 'A game slug, e.g. `sect-battle`. Leave out for every game.' } },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'read_kit_file',
    title: 'Read a kit file',
    description: 'Read one file from a game\'s kit: text for text files, base64 otherwise, with its sha.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '`<game>/<file>`, e.g. `sect-battle/GUIDE.md`.' } },
      required: ['path'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'revert_kit_file',
    title: 'Revert a kit file',
    description: 'Point a kit file back at one of its earlier versions (a sha list_kit_files shows under history).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '`<game>/<file>`.' },
        sha: { type: 'string', description: 'The earlier version\'s sha256.' },
        by: { type: 'string', description: 'Who reverted it.' },
      },
      required: ['path', 'sha'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'remove_kit_file',
    title: 'Remove a kit file',
    description: 'Take a file out of a game\'s kit. Its versions stay, so revert_kit_file brings it back.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '`<game>/<file>`.' } },
      required: ['path'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_books',
    title: 'List the library\'s books',
    description: 'Every book in the library (admin/books) with its id, slug, status and how many of its quests are draft, active (approved) or archived. Read only.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'book_quests',
    title: 'Read one book\'s quests',
    description: 'The quests made from one book, so the map can offer them through an NPC. Name the book by id, slug or title; status is active (approved, the default), draft, archived or all. Read only.',
    inputSchema: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'The book\'s id, slug or title (part of a title works when it names one book).' },
        status: { type: 'string', enum: ['active', 'draft', 'archived', 'all'], description: 'Which quests; active by default.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'At most this many quests, oldest first; 50 by default.' },
      },
      required: ['book'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'book_manifest',
    title: 'One book\'s edition and reading plan',
    description: 'A book in Admin Books named by exact id or slug: which edition its stored text is (source-file SHA-256, page count, text SHA-256), whether that still holds, its table of contents and authoring sections, and how to read it all with book_read. Never returns the text. Pass expect_source_sha256 to check the edition against a known file. Read only.',
    inputSchema: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'The book\'s exact id or slug (list_books gives both).' },
        expect_source_sha256: { type: 'string', description: 'Optional: the SHA-256 of the file you expect; the answer says whether it matches.' },
      },
      required: ['book'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'book_read',
    title: 'Read a book\'s text in order',
    description: 'One window of a book\'s stored text (Admin Books), at most 40,000 characters, named by the edition hash book_manifest gives. Read from offset 0 and pass back next.offset until next is null and reachedEndOfBook is true; the windows never overlap and never skip. Or read pages {from, to}. Each answer gives its range, pages, coverage and the chunk\'s SHA-256. A read of a different or changed edition is refused. Read only.',
    inputSchema: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'The book\'s exact id or slug.' },
        edition: { type: 'string', description: 'The text SHA-256 from book_manifest (read.edition); the first 16 or more hex characters also work.' },
        offset: { type: 'integer', minimum: 0, description: 'Where to start, in characters; 0 by default. Pass back next.offset to continue.' },
        until: { type: 'integer', minimum: 0, description: 'Stop before this offset; the end of the book by default. Pass back next.until to continue.' },
        pages: {
          type: 'object',
          description: 'Read whole PDF pages instead, 1-based and inclusive; with offset to continue inside them.',
          properties: { from: { type: 'integer', minimum: 1 }, to: { type: 'integer', minimum: 1 } },
          required: ['from'],
        },
        max_chars: { type: 'integer', minimum: 1, maximum: 40000, description: 'Most characters in this window; 12,000 by default.' },
      },
      required: ['book', 'edition'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'chatgpt_claim',
    title: 'Claim a ticket as the ChatGPT lane',
    description: 'Take the oldest ready ticket in the chatgpt lane, or the ticket named by ticketId, as this authenticated ChatGPT identity. Returns the claimId and fencingToken every later move must present. A second claim by the same principal returns its live claim instead of a duplicate. Refuses a council token, an unknown client, a dark lane and a ticket already claimed. Interactive and pull-only: nothing here runs unattended.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string', description: 'Optional: claim this ticket only, if it is ready in the chatgpt lane.' },
        by: { type: 'string', description: 'Optional: a short note naming the conversation, kept as the claim note.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'chatgpt_checkpoint',
    title: 'Write a checkpoint on the held ticket',
    description: 'Append one durable checkpoint to a claim held by this principal: what was done, the revision and the next step. The claimId, fencingToken and live lease must all hold. A checkpoint survives the conversation and is read back by chatgpt_context. Set private to keep it for this principal only.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string', description: 'The claimed ticket.' },
        claimId: { type: 'string', description: 'The claimId chatgpt_claim returned.' },
        fencingToken: { type: 'integer', description: 'The fencingToken chatgpt_claim returned.' },
        summary: { type: 'string', description: 'What was done, in one or two sentences.' },
        revision: { type: 'string', description: 'Optional: the commit or revision, 7 to 40 hex characters.' },
        next: { type: 'string', description: 'Optional: the next executable step for a successor.' },
        private: { type: 'boolean', description: 'true keeps this checkpoint out of another principal\'s context read.' },
      },
      required: ['ticketId', 'claimId', 'fencingToken', 'summary'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'claude_context',
    title: 'Read everything a Claude-lane ticket needs',
    description: 'One call before you work a ticket or a topic: the ticket with its parent quest, basic move and bounce history (why earlier workers released it), his rulings on its rows, the graph around it, its goal\'s frontier, the records and looks that name the topic, and any canon blocks you name in `canon`. With a ticketId it writes a context receipt on the ticket and returns its id; close the ticket citing it (`context` on done, `--context <id>` on board/work.py done). A hole in what it returns is a ticket (post_ticket), not something to improvise around.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string', description: 'The ticket you claimed. Gives the full read and a receipt.' },
        topic: { type: 'string', description: 'A topic when there is no ticket (or to widen the record search). Defaults to the ticket title.' },
        canon: { type: 'string', description: 'Comma-separated canon block names to include (see canon_lookup).' },
        by: { type: 'string', description: 'Who is reading, kept on the receipt.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'chatgpt_context',
    title: 'Read inherited lane context',
    description: 'Read the durable context of a chatgpt ticket before claiming it: its checkpoints, last receipt, contract and any inheritance manifest. A checkpoint marked private is counted but returned only to the principal that wrote it. Read only.',
    inputSchema: {
      type: 'object',
      properties: { ticketId: { type: 'string', description: 'The chatgpt ticket whose context to read.' } },
      required: ['ticketId'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'chatgpt_renew',
    title: 'Renew the ChatGPT claim lease',
    description: 'Extend the lease on a claim this principal holds. An expired claim is refused, so renewal cannot revive a recovered ticket. Returns the new leaseUntil.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string' },
        claimId: { type: 'string' },
        fencingToken: { type: 'integer' },
      },
      required: ['ticketId', 'claimId', 'fencingToken'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'chatgpt_release',
    title: 'Release the ChatGPT claim',
    description: 'Give the claimed ticket back to the lane. The fence must hold. Checkpoints stay on the ticket for the next claimant. A release after three claims rests held, as the queue does for every lane.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string' },
        claimId: { type: 'string' },
        fencingToken: { type: 'integer' },
        reason: { type: 'string', description: 'Optional: why it is released, kept as the ticket result.' },
      },
      required: ['ticketId', 'claimId', 'fencingToken'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'chatgpt_complete',
    title: 'Complete the ticket with evidence',
    description: 'Finish the claimed ticket. Evidence must name a revision, a summary and either commands with their exit status (all zero) or an https link. A concept-art ticket (one that needs an image model) is finished by its pictures instead: a summary and evidence.pictures, the ids put_picture returned (each is checked against the store), and no revision is asked for; finishing it hands the pictures to the build ticket waiting on it. Writes a receipt naming the lane, principal, revision, commands and context digest. Repeating the same completion returns the same receipt and writes nothing. The fence must hold.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string' },
        claimId: { type: 'string' },
        fencingToken: { type: 'integer' },
        evidence: {
          type: 'object',
          properties: {
            revision: { type: 'string', description: 'The commit or revision, 7 to 40 hex characters.' },
            summary: { type: 'string', description: 'What was done and what it shows.' },
            commands: {
              type: 'array',
              items: { type: 'object', properties: { command: { type: 'string' }, exit: { type: 'integer' } }, required: ['command', 'exit'] },
              description: 'The commands that ran and their exit status. Every one must be 0.',
            },
            url: { type: 'string', description: 'An https link to the evidence, when no command covers it.' },
            pictures: { type: 'array', items: { type: 'string' }, description: 'Concept-art tickets: the stored picture ids (64-hex sha256 from put_picture, or foundry-image ids). Each must be in the store.' },
            inheritance: { type: 'object', description: 'The inheritance submission the gate checks (inheritance_check shows what is missing first): {receiver: your lane, manifestDigest: the pin, sources: [{ref, digest: sha256 of the body you read}], bindings: [{requirement, target: live/<game>/<file> or uaf:<id>@<sha>, sha}], runtime: [{requirement, kind: browser-preflight | motion-frames, pictures: [put_picture sha256]}], artDirection: record id, contracts: [{requirement, contract: the design contract JSON, receipt: the box-signed conformance.json text}] for a character, environment or ui-surface, files: [<game>/<file> published]}.' },
          },
          required: ['summary'],
        },
      },
      required: ['ticketId', 'claimId', 'fencingToken', 'evidence'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'lane_availability',
    title: 'Read lane availability and capacity',
    description: 'Every lane with its lamp, deck, live claims and capacity, saying which lanes are interactive sessions and which are unattended workers. The chatgpt and claude-team lanes report pull-only and their own-identity requirement; a closed session is never counted as a running worker. Read only.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'whoami',
    title: 'Which board this key reaches',
    description: 'Name the board, the server, the deployment and the tools, so a client can prove its key works.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  ...LOOP_TOOLS,
  ...LOOK_TOOLS,
  ...SPRITE_TOOLS,
  ...FOUNDRY_TOOLS,
  ...FOUNDRY_FILE_TOOLS,
  ...ASSET_FOUNDRY_TOOLS,
  ...LEDGER_MCP_TOOLS,
  ...CUSTOM_BAR_MCP_TOOLS,
  ...BAR_QUERY_TOOLS,
]

/**
 * The claude-team lane's tools are the chatgpt lane's, renamed (Wendell, 2026-12-15: his Claude Team account as a
 * backup lane). The claim, fence, checkpoint and evidence rules are the same; they read the Claude Team allowlist
 * instead (src/lib/work/chatgpt-lane.ts LANE_SPECS), so a ChatGPT grant cannot work this lane or the other way round.
 */
const toClaudeTeam = (text: string): string =>
  text.replace(/chatgpt_/g, 'claude_team_').replace(/\bchatgpt\b/g, 'claude-team').replace(/ChatGPT/g, 'Claude Team')
TOOLS.push(...TOOLS.filter((t) => t.name.startsWith('chatgpt_'))
  .map((t) => JSON.parse(toClaudeTeam(JSON.stringify(t))) as (typeof TOOLS)[number]))

type Principal = { via: 'council-token' } | { via: 'lane-token'; lane: string } | { via: 'oauth'; playerId: string; clientId: string; scope: typeof SCOPE | typeof SCOPE_READ }

/** The council token and a `council` grant read and write; a `council:read` grant reads only. */
const scopeOf = (who: Principal): string => (who.via === 'oauth' ? who.scope : who.via === 'lane-token' ? SCOPE_READ : SCOPE)
const LOOP_TOOL_NAMES = new Set<string>(LOOP_TOOLS.map((t) => t.name))
/** A lane token reads the board and calls the four work loop tools for its own lane; it never writes anything else. */
const toolAllowedForWho = (who: Principal, tool: string): boolean =>
  who.via === 'lane-token' ? READ_ONLY_TOOLS.includes(tool) || LOOP_TOOL_NAMES.has(tool) : toolAllowedFor(scopeOf(who), tool)

function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, {
    status: 401,
    headers: { ...NO_STORE, 'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl()}"` },
  })
}

/** Who is calling: the council token (agents) or an OAuth access token (a claude.ai connector); otherwise a refusal. */
function authenticate(req: NextRequest): Principal | NextResponse {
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
    if (who) return { via: 'oauth', ...who }
  }
  if (!secret) return NextResponse.json({ error: 'COUNCIL_MENU_TOKEN not configured' }, { status: 503, headers: NO_STORE })
  return unauthorized()
}

function rpcResult(id: RpcId, result: Record<string, unknown>) {
  // Every 2026-07-28 result says whether it is complete; an older client ignores the field.
  return NextResponse.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } }, { headers: NO_STORE })
}

function rpcError(id: RpcId, code: number, message: string, status = 200, data?: unknown) {
  const error = data === undefined ? { code, message } : { code, message, data }
  return NextResponse.json({ jsonrpc: '2.0', id, error }, { status, headers: NO_STORE })
}

const INSTRUCTIONS = 'The Council Board on bars-engine. Store a picture with put_picture, post a question, position, '
  + 'term, cause or battle with post_rows, and see one back with read_picture. Every row carries its pass and a '
  + 'lane naming the environment that posted it. Run the reach test first (council/faces.yaml in '
  + 'six-faces-council, or the six-faces skill this server publishes). A question for Wendell is a row, never a line '
  + 'in a pull request. A round starts at pipeline_status and asset_brief, and asset_verify reads the judge receipt '
  + 'before its look posts. A character is composed with compose_sprite, from the parts list_sprite_parts answers: the '
  + 'tall 96x256 sheet and the stock 96x128 one, with the recipe and every source hash, and nothing published. '
  + 'Play the five basic moves for real: each move is a create_custom_bar (moveType wakeUp, openUp, cleanUp, growUp or showUp, '
  + 'with `agent` naming you) first, then a log_move against the ticket; a vibeulon is a felt shift only the board owner '
  + 'awards. See docs/move-protocol.md. Lane slots follow live available chats: each live opted-in chat with no claim adds '
  + 'one slot, within the lane floor and ceiling (Freebuff floor 4, default ceiling 8, set by WORK_LANE_FLOORS and '
  + 'WORK_LANE_CEILINGS). work_begin refuses with no_slots_available at capacity or when the lane usage lamp reports the '
  + 'usage limit. A slot frees when the ticket closes, the claim is released, the heartbeat lapses, or usage resets. A '
  + 'chat holds one live claim.'

const CAPABILITIES = {
  tools: { listChanged: false },
  resources: {},
  extensions: { [SKILLS_EXT]: {} },
}

/** The skills extension's methods and the resource reads behind them; null when the method is not one of them. */
async function skillsMethod(id: RpcId, method: string, params: Record<string, unknown>, missing: number) {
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
      return rpcResult(id, { resources: [LOOK_RESOURCE, ...resources], ...CACHE })
    }
    case 'resources/templates/list':
      return rpcResult(id, { resourceTemplates: [], ...CACHE })
    case 'resources/read': {
      // The look card's page (MCP Apps): one ui:// resource, drawn beside show_look's answer.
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
function namesDesignFace(data: Record<string, unknown>): boolean {
  const faces = Array.isArray(data.faces) ? data.faces.join(' ') : typeof data.faces === 'string' ? data.faces : ''
  const named = faces.toLowerCase()
  return DESIGN_FACES.some((f) => named.includes(f))
}

function isDesignLook(data: Record<string, unknown>): boolean {
  if (!data.look && data.kind !== 'look') return false
  return namesDesignFace(data)
}

/** A lane's work receipt: a branch's own check and still, shown so he can see what moved. Not a design pass. */
function isLaneReceipt(data: Record<string, unknown>): boolean {
  return data.receipt === true
    && typeof data.lane === 'string' && data.lane.trim() !== ''
    && typeof data.pr === 'string' && data.pr.trim() !== ''
}

/** The sentence that refuses a design look without a sealed pass, or null when the look may be posted. */
async function unsealedPass(docId: string, data: Record<string, unknown>): Promise<string | null> {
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
const boardGateStore: GateStore = {
  exists: async (id) => (await latestDoc('council', 'rows', id)) !== null,
  candidates: async (query) => {
    const hits = await findDocs('council', 'rows', { query, kind: 'questions', limit: 30 }).catch(() => [])
    const rows = await Promise.all(hits.map(h => latestDoc('council', 'rows', h.docId)))
    const states = await readAnswers(hits.map(h => h.docId))
    return hits.flatMap((h, i) => rows[i] ? [{ id: h.docId, data: rows[i] as Record<string, unknown>, open: states[i]?.state === 'open' }] : [])
  },
  openTickets: async () => (await db.workTicket.findMany({ where: { state: { in: ['ready', 'claimed', 'held'] } },
    select: { id: true, title: true, brief: true, state: true, result: true, basis: true }, take: 500 })),
}

/** The board gate refuses from this moment (2026-12-21 00:00 UTC); before it, the gate only warns. */
const GATE_ENFORCE_FROM = Date.parse('2026-12-21T00:00:00Z')

async function postRows(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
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

async function readRows(args: Record<string, unknown>): Promise<ToolResult> {
  const ids = Array.isArray(args.ids)
    ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
    : []
  if (ids.length === 0) return bad('read_rows needs ids: the rows to read')
  const collection = typeof args.collection === 'string' && args.collection.trim() ? args.collection : 'rows'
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

async function findRecords(args: Record<string, unknown>): Promise<ToolResult> {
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

async function putPicture(args: Record<string, unknown>): Promise<ToolResult> {
  const data = typeof args.data === 'string' ? args.data : ''
  if (!data) return bad('put_picture needs data: the picture as base64 or as a data:image URI')
  const stored = await storePicture({
    data,
    type: typeof args.type === 'string' ? args.type : undefined,
    round: typeof args.round === 'string' ? args.round : undefined,
    maker: typeof args.maker === 'string' ? args.maker : 'mcp',
    path: typeof args.path === 'string' ? args.path : undefined,
  })
  if (stored.error || !stored.picture) return bad(stored.error ?? 'the picture was not stored')
  return ok(stored.picture)
}

function researchPage(args: Record<string, unknown>) {
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) ? Math.max(1, Math.min(args.limit, 50)) : 10
  const offset = typeof args.offset === 'number' && Number.isSafeInteger(args.offset) ? Math.max(0, args.offset) : 0
  return { limit, offset }
}

async function searchResearch(args: Record<string, unknown>): Promise<ToolResult> {
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  if (query.length > 300) return bad('The research query is limited to 300 characters.')
  const { limit, offset } = researchPage(args)
  const matches = await findResearch(query, limit + 1, offset)
  return ok({ records: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null })
}

async function listResearchImages(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.researchId !== 'string' || !args.researchId.trim()) return bad('Supply a research ID.')
  const { limit, offset } = researchPage(args)
  const matches = await listResearchReferences(args.researchId, limit + 1, offset)
  // Files deposited through foundry_file_* belong to the study too; each names the call that answers it.
  const files = offset === 0 ? await listResearchFiles(args.researchId, 100).catch(() => []) : []
  const resolved = (await Promise.all(files.map(f => resolveReference(f.id)))).filter(Boolean)
  return ok({ references: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null, files: resolved })
}

async function registerExistingBibleReference(args: Record<string, unknown>): Promise<ToolResult> {
  if (Object.keys(args).some(k => k !== 'sheetId' && k !== 'dryRun') ||
      typeof args.sheetId !== 'string' ||
      (args.dryRun !== undefined && typeof args.dryRun !== 'boolean')) return bad('Supply a reviewed sheet ID and optional boolean dryRun.')
  try {
    return ok(await registerReviewedStoredReference(reviewedBibleAssociation(args.sheetId), args.dryRun !== false))
  } catch (error) {
    return bad(error instanceof Error ? error.message : 'Stored reference registration refused.')
  }
}

async function publishResearchImage(args: Record<string, unknown>): Promise<ToolResult> {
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
async function readResearchModel(args: Record<string, unknown>): Promise<ToolResult> {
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

async function readPicture(args: Record<string, unknown>): Promise<ToolResult> {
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
      if (!view.preview) return { content: [pictureContent(view.bytes, view.type)], isError: false }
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
        if (decoded) return { content: [pictureContent(decoded.bytes, decoded.type)], isError: false }
        return bad(`${args.docId}: the picture at ${args.field} cannot be read`)
      }
    }
    if (!sha) return bad(`${args.docId} holds no stored picture at ${args.field}`)
  }
  if (!sha) return bad('read_picture needs a sha256, a board URL, or a docId and field')

  const got = await readPictureBytes(sha)
  if (!got) return bad(`the content store does not hold ${sha}`)
  const type = typeof args.type === 'string' && args.type.startsWith('image/') ? args.type : got.type
  return { content: [pictureContent(got.bytes, type)], isError: false }
}

async function resolveReferenceTool(args: Record<string, unknown>): Promise<ToolResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return bad('Supply an ID or link as id.')
  if (id.startsWith('uaf:')) { try { return ok(await resolveAssetAnswer(id)) } catch (e) { return bad(errText(e)) } }
  const ref = await resolveReference(id)
  if (!ref) return bad(`${id} names nothing the store holds. A private picture needs its foundry-image- or foundry-file- ID, not its hash alone.`)
  return ok(ref)
}

async function listPicturesTool(args: Record<string, unknown>): Promise<ToolResult> {
  const round = typeof args.round === 'string' && args.round.trim() ? args.round.trim() : undefined
  return ok({ pictures: await listPictures(round) })
}

async function postBoardDocs(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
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
  const result = await sessionWriteGoverned(db, writes, dry, undefined, undefined, source)
  const edgeErrors = dry ? [] : await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  return ok({ board: 'council', dry, ...result, postedAs: source, ...(edgeErrors.length ? { edgeErrors } : {}) })
}

/**
 * award_vibeulon: one call for a felt shift on a piece of work (src/lib/board/award.ts). Dry unless the board owner's own
 * sign-in asks for a live write: a vibeulon speaks for his economy, so no agent token and no other player writes one.
 */
async function awardVibeulonTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const owner = boardOwnerId()
  const own = who.via === 'oauth' && who.scope === SCOPE && !!owner && who.playerId === owner
  const wantsLive = args.dry === false
  const reporterId = who.via === 'oauth' ? who.playerId
    : (typeof args.reporter === 'string' && args.reporter.trim() ? args.reporter.trim() : owner)
  if (!reporterId) return bad('award_vibeulon needs reporter: the player who felt the shift (no board owner is configured)')
  const input = { target: typeof args.target === 'string' ? args.target : '', dissatisfaction: args.dissatisfaction,
    satisfaction: args.satisfaction, vector: args.vector, channel: args.channel, from: args.from, to: args.to, note: args.note,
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
  const already = !!(await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: a.docId }, select: { docId: true } }))
  const answer = { board: 'council', docId: a.docId, target: a.target, targetFound, mints: a.mints, why: a.why, charge: a.charge,
    vibeulon: a.vibeulon, holder: a.holder, agent, agentFrom, edges: a.edges, already }
  if (!wantsLive || already) return ok({ ...answer, dry: true,
    ...(already ? { note: 'This award is already in the store; nothing new to write.' } : {}) })
  if (!own) return ok({ ...answer, dry: true, refused: 'A live award is the board owner\'s own: only his own sign-in writes one. This is the dry run.' })
  if (targetFound === false) return bad(`award_vibeulon: ${a.target} is not in the store, so the award would cite nothing`)
  const source = authorStamp(who, byOf(args))
  const writes: SessionDoc[] = [{ collection: 'records', docId: a.docId, mode: 'set', data: a.data }]
  const result = await sessionWrite(db, writes, false, undefined, undefined, source)
  const edgeErrors = await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  return ok({ ...answer, dry: false, ...result, postedAs: source, ...(edgeErrors.length ? { edgeErrors } : {}) })
}

/**
 * answer_row: his answer given in a chat, saved on an open Council question (src/lib/board/chat-answer.ts). An answer is
 * his ruling, so only the board owner's own sign-in writes one; an agent token or another player is refused outright.
 */
async function answerRowTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return bad('answer_row needs id: the question row he answered')
  const owner = boardOwnerId()
  if (!owner) return bad('answer_row: no board owner is configured (BOARD_OWNER_PLAYER_ID)')
  if (who.via !== 'oauth' || who.scope !== SCOPE || who.playerId !== owner)
    return bad('answer_row: an answer is the board owner\'s own. Only his own sign-in saves one; this caller is '
      + (who.via === 'oauth' ? `player ${who.playerId}` : 'an agent token') + '. Ask him to tap it on the board.')
  const data: Record<string, unknown> = { savedAt: new Date().toISOString(), via: `chat:${clientHost(who.clientId)}` }
  if (args.choice !== undefined) data.choice = args.choice
  if (args.steer !== undefined) data.steer = args.steer
  const check = await checkChatAnswer(id, data)
  if (!check.ok) return bad(`answer_row: ${check.error}`)
  const answer = { board: 'council', id, choice: check.data.choice ?? null, label: check.label,
    steer: check.data.steer ?? null, via: check.data.via }
  if (args.dry === true) return ok({ ...answer, dry: true })
  const source = authorStamp(who)
  const row = await db.boardSave.create({ data: { board: 'council', collection: 'questions', docId: id, data: check.data as object,
    recordedAt: null, record: null, source }, select: { receivedAt: true } })
  const work = await afterBoardSave('council', 'questions', id, check.data)
  return ok({ ...answer, dry: false, savedAt: row.receivedAt, postedAs: source, ...(work ? { work } : {}) })
}

/** log_move: a thread's basic-move result as a record that cites its ticket (src/lib/board/move-log.ts). */
async function logMoveTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const built = buildMoveLog({ ticket: args.ticket, move: args.move, result: args.result, agent: args.agent,
    pendingAward: args.pendingAward, at: new Date().toISOString() })
  if (!built.ok) return bad(`log_move: ${built.errors.join('; ')}`)
  const t = await db.workTicket.findUnique({ where: { id: built.ticket }, select: { id: true } })
  if (!t) return bad(`log_move: ${built.ticket} is not a ticket the store holds`)
  const already = !!(await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true } }))
  const answer = { board: 'council', docId: built.docId, move: built.move, ticket: built.ticket, already, path: built.data.path }
  if (args.dry !== false || already) return ok({ ...answer, dry: true, ...(already ? { note: 'This move is already logged.' } : {}) })
  const source = authorStamp(who, byOf(args))
  const writes: SessionDoc[] = [{ collection: 'records', docId: built.docId, mode: 'set', data: built.data }]
  const result = await sessionWrite(db, writes, false, undefined, undefined, source)
  const edgeErrors = await edgesAfterWrite(db, writes, result.written, source).catch(() => [])
  const head = await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'records', docId: built.docId }, select: { docId: true } })
  return ok({ ...answer, dry: false, ...result, readBack: !!head, postedAs: source, ...(edgeErrors.length ? { edgeErrors } : {}) })
}

async function listTickets(args: Record<string, unknown>): Promise<ToolResult> {
  const lane = typeof args.lane === 'string' && args.lane ? args.lane : undefined
  const state = typeof args.state === 'string' && args.state ? args.state : undefined
  const words = typeof args.query === 'string' ? args.query.trim().split(/\s+/).filter(Boolean).slice(0, 8) : []
  const take = typeof args.limit === 'number' ? Math.max(1, Math.min(Math.floor(args.limit), 100)) : 100
  const cursor = typeof args.cursor === 'string' && args.cursor.trim() ? args.cursor.trim() : undefined
  const tickets = await db.workTicket.findMany({
    where: { AND: [{ lane, state }, { lane: { not: EXECUTION_LANE } }, ...words.map(w => ({ title: { contains: w, mode: 'insensitive' as const } }))] },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: take + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, title: true, brief: true, basis: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true, result: true, createdAt: true } })
  const page = tickets.slice(0, take)
  const next = tickets.length > take ? page[page.length - 1].id : null
  return ok({ board: 'council', tickets: page.map(({ brief, basis, ...t }) => ({ ...t, lacks: contractGaps(contractOf(basis, brief)) })), next })
}

async function readTicket(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('read_ticket needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  const contract = contractOf(t.basis, t.brief)
  const links = await neighbours(`ticket:${t.id}`, { direction: 'both', limit: 40 }).catch(() => [])
  return ok({ board: 'council', ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes,
    claimedBy: t.claimedBy, attempts: t.attempts, createdAt: t.createdAt, doneAt: t.doneAt, brief: t.brief, result: t.result,
    basis: t.basis }, contract, lacks: contractGaps(contract), line: contractLine(contract), links })
}

async function claudeContextTool(args: Record<string, unknown>, who: unknown): Promise<ToolResult> {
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

async function ticketCheck(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('ticket_check needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  const contract = contractOf(t.basis, t.brief)
  return ok({ board: 'council', ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes },
    contract, lacks: contractGaps(contract), line: contractLine(contract) })
}

async function steerTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.lane !== 'string') return bad('steer_ticket needs id and lane')
  const r = await steerTicket(db, args.id, args.lane, 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes }, ...('split' in r && r.split ? { split: r.split } : {}), ...('quests' in r && r.quests ? { quests: r.quests } : {}), ...('bounce' in r && r.bounce ? { bounce: r.bounce } : {}) })
}

async function amendTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('amend_ticket needs id')
  const { id, reason, by, ...amendment } = args
  const r = await amendTicket(db, id.trim(), amendment, typeof by === 'string' && by.trim() ? by.trim() : 'mcp', typeof reason === 'string' ? reason : '')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', changed: r.changed, fields: r.fields, ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes },
    contract: r.contract, lacks: r.lacks, line: r.line, amendments: r.amendments })
}

async function farmWorldTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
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

/** The interactive lanes' tools: chatgpt_* and claude_team_*, each read against its own lane's allowlist. */
async function chatgptTool(name: string, args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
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

async function closeTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.result !== 'string') return bad('close_ticket needs id and result')
  const pictures = Array.isArray(args.pictures) ? args.pictures.filter((x): x is string => typeof x === 'string').slice(0, 50) : []
  const r = await closeTicket(db, args.id, args.result.slice(0, 2000), 'mcp', new Date(), pictures)
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, result: r.ticket.result }, ...(r.released.length ? { released: r.released } : {}) })
}

async function pipelineStatusTool(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  return ok(statusLines(await pipelineStatus(s.strand)).join('\n'))
}

async function pipelineNextTool(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  return ok(nextLines(await pipelineNext(s.strand)).join('\n'))
}

async function loopChecks(args: Record<string, unknown>): Promise<ToolResult> {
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

async function assetBriefTool(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const node = typeof args.node === 'string' ? args.node : undefined
  const r = await assetBrief(s.strand, node)
  if (!r.brief) return bad(r.error ?? `${s.strand}: the brief could not be read`)
  return ok(r.brief.brief)
}

async function assetVerify(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const round = typeof args.round === 'string' ? args.round.trim() : ''
  if (!round) return bad('asset_verify needs round: the round folder, e.g. `2026-11-09-cc-gate-look-13`')
  const v = await verifyRound(s.strand, round)
  if (!v.ok) return bad(refusalLines(v).join('\n'))
  return ok({ ok: true, judge: v.judge, refused: [], registry: v.registry, source: v.source })
}

async function canonLookup(args: Record<string, unknown>): Promise<ToolResult> {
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

async function ontologyProfileTool(args: Record<string, unknown>): Promise<ToolResult> {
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

async function mechanicEval(args: Record<string, unknown>): Promise<ToolResult> {
  const mechanic = typeof args.mechanic === 'string' ? args.mechanic : ''
  const state = args.state && typeof args.state === 'object' && !Array.isArray(args.state)
    ? (args.state as Record<string, unknown>)
    : {}
  const r = await evaluateMechanic(mechanic, state)
  if (!r.result) return bad(r.error ?? `no mechanic named ${mechanic}`)
  return ok(r.result)
}

async function facesLens(args: Record<string, unknown>): Promise<ToolResult> {
  const s = strandOf(args)
  if ('error' in s) return bad(s.error)
  const l = await faceLens(s.strand)
  if (!l.faces.length)
    return bad(l.notes[0] ?? `${s.strand}: no face lens could be read from council/faces.yaml`)
  return ok(l)
}

type DoubtTheme = 'capable' | 'worthy' | 'enough' | 'belong' | 'other'
const DOUBT_THEMES: { theme: DoubtTheme; test: RegExp; moving: string; step: string }[] = [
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
const DOUBT_OTHER = {
  moving: 'Under this doubt sits something you care about enough to be afraid for. The fear is loudest around the things that matter to you.',
  step: 'Name the thing you care about in one plain sentence, write it somewhere you will see it tomorrow, and do the first five minutes of it today.',
}

function shamanIntake(args: Record<string, unknown>): ToolResult {
  const doubt = typeof args.doubt === 'string' ? args.doubt.trim().slice(0, 2000) : ''
  if (!doubt) return bad('shaman_intake needs doubt: the doubt in his or her own words')
  const hit = DOUBT_THEMES.find((t) => t.test.test(doubt))
  const r = hit ?? { theme: 'other' as DoubtTheme, ...DOUBT_OTHER }
  return ok({ board: 'council', face: 'shaman', theme: r.theme, doubt, underneath: r.moving, next_step: r.step })
}

const byOf = (args: Record<string, unknown>) => typeof args.by === 'string' && args.by.trim() ? args.by.trim().slice(0, 80) : undefined
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400)

async function putContentTool(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_CONTENT_FILES) : []
  if (files.length === 0) return bad('put_content needs files: [{path, text} or {path, base64}]')
  try {
    const r = await putContent(files as never, args.dry === true)
    const out = { board: 'council', dry: args.dry === true, by: byOf(args), ...r }
    const wrote = r.results.some(x => x.status !== 'refused')
    return r.mismatched.length || !wrote ? { content: [text(out)], isError: true } : ok(out)
  } catch (e) { return bad(errText(e)) }
}

async function postTicketTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  try {
    const r = await postChatTicket(db, { ...args, postedAs: authorStamp(who, byOf(args)) })
    return r.ok ? ok({ board: 'council', ticket: { id: r.id, lane: r.lane, state: r.state }, ...(r.build ? { build: r.build } : {}) }) : bad(r.error)
  } catch (e) { return bad(errText(e)) }
}

async function putLiveFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (files.length === 0) return bad('put_live_files needs files: [{path, text} or {path, base64}]')
  const by = byOf(args)
  // The inheritance gate (inheritance-boundary.ts): a governed game's canonical files publish only when the knowledge
  // they must inherit is retrieved, bound into these bytes and shown running. Candidate paths stay exploratory.
  const { gatePublication } = await import('@/lib/work/inheritance-boundary')
  const gate = await gatePublication(files.map((raw) => {
    const f = (raw ?? {}) as Record<string, unknown>
    return { path: typeof f.path === 'string' ? f.path.trim() : '', ...(typeof f.text === 'string' ? { text: f.text } : {}) }
  }), args.inheritance as never)
  if (!gate.ok) return bad(gate.error)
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
    try { published.push(await putLiveFile(path, bytes, by)) } catch (e) { refused.push(errText(e)) }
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
  const out = { published, refused }
  return published.length ? ok(out) : { content: [text(out)], isError: true }
}

async function readLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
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

async function revertLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const sha = typeof args.sha === 'string' ? args.sha.trim() : ''
  if (!/^[0-9a-f]{64}$/.test(sha)) return bad('revert_live_file needs sha: a 64-character sha256 from list_live_files')
  try { return ok(await revertLiveFile(path, sha, byOf(args))) } catch (e) { return bad(errText(e)) }
}

async function removeLiveFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = livePathError(path)
  if (why) return bad(why)
  try { return ok(await removeLiveFile(path)) } catch (e) { return bad(errText(e)) }
}

async function putKitFiles(args: Record<string, unknown>): Promise<ToolResult> {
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

async function readKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = kitPathError(path)
  if (why) return bad(why)
  const got = await readKitFile(path)
  if (!got) return bad(`${path}: not in the kit (list_kit_files shows what is)`)
  const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
  return ok({ path, sha: got.entry.sha, type: got.entry.type, at: got.entry.at, ...(got.entry.by ? { by: got.entry.by } : {}),
    ...(isKitText(path) ? { text: new TextDecoder().decode(bytes) } : { base64: Buffer.from(bytes).toString('base64') }) })
}

async function revertKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const sha = typeof args.sha === 'string' ? args.sha.trim() : ''
  if (!/^[0-9a-f]{64}$/.test(sha)) return bad('revert_kit_file needs sha: a 64-character sha256 from list_kit_files')
  try { return ok(await revertKitFile(path, sha, byOf(args))) } catch (e) { return bad(errText(e)) }
}

async function removeKitFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const why = kitPathError(path)
  if (why) return bad(why)
  try { return ok(await removeKitFile(path)) } catch (e) { return bad(errText(e)) }
}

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
  const loop = await callLoopMcpTool(name, args, who, db)
  if (loop) return loop
  if (KAGGLE_TOOLS.some(t => t.name === name)) {
    try { return ok(await kaggleTool(who, name, args, process.env, fetch, db)) } catch (e) { return bad(e instanceof CapabilityRefusal ? e.message : 'Kaggle request refused or upstream unavailable') }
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
  if (name === 'read_rows') return readRows(args)
  if (name === 'find_records') return findRecords(args)
  if (name === 'put_picture') return putPicture(args)
  if (name === 'read_picture') return readPicture(args)
  if (name === 'list_pictures') return listPicturesTool(args)
  if (name === 'post_board_docs') return postBoardDocs(args, who)
  if (name === 'list_tickets') return listTickets(args)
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
  if (name === 'ticket_check') return ticketCheck(args)
  if (name === 'inheritance_check') {
    const t = typeof args.ticketId === 'string' ? await db.workTicket.findUnique({ where: { id: args.ticketId }, select: { basis: true } }) : null
    if (typeof args.ticketId === 'string' && !t) return bad(`No ticket ${args.ticketId}`)
    const { inheritanceCheck } = await import('@/lib/work/inheritance-boundary')
    const r = await inheritanceCheck(args, t?.basis ?? null)
    return 'error' in r ? bad(String(r.error)) : ok(r)
  }
  if (name === 'read_ticket') return readTicket(args)
  if (name === 'bar_alignment') {
    if (typeof args.id !== 'string' || !args.id.trim()) return bad('bar_alignment needs id')
    const id = args.id.trim()
    const got = await readAlignment(id, storeLookup(db as never), async node => (await neighbours(node, { direction: 'out', limit: 100 }).catch(() => [])).map(l => ({ node: l.node, kind: l.kind })))
    return got ? ok({ board: 'council', ...got }) : bad(`No record ${id}`)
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
    const links = await neighbours(args.node, { direction: dir, kind: typeof args.kind === 'string' ? args.kind : undefined,
      limit: typeof args.limit === 'number' ? args.limit : undefined })
    const charge = await chargeOfNode(args.node)
    return ok({ board: 'council', node: args.node, links, ...(charge ? { charge } : {}) })
  }
  if (name === 'frontier') {
    try {
      if (typeof args.goal !== 'string' || !args.goal.trim()) return ok({ board: 'council', goals: await listGoals() })
      return ok({ board: 'council', ...(await goalFrontier(args.goal, typeof args.limit === 'number' ? args.limit : 15)) })
    } catch (e) { return bad(errText(e)) }
  }
  if (name === 'graph_backfill') {
    try {
      return ok({ board: 'council', ...(await backfillEdges(db, { after: typeof args.after === 'string' ? args.after : undefined,
        take: typeof args.take === 'number' ? args.take : undefined,
        pass: args.pass === 'tickets' || args.pass === 'live' ? args.pass : 'docs' })) })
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
  if (name === 'amend_ticket') return amendTool(args)
  if (name === 'farm_world_change' || name === 'farm_world_read') return farmWorldTool(name, args)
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
    return ok({ board: 'council', rows: await checkVisible(ids) })
  }
  if (name === 'list_open') {
    const n = Number(args.limit)
    const lim = Number.isInteger(n) && n >= 1 ? Math.min(n, 200) : 50
    // A blank 500 here hides the whole pile: what waits on him, and what waits on a lane. Name the failure instead.
    try {
      return ok(await listOpen(lim))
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
  if (name === 'play_read' || name === 'play_say') {
    // A BAR is the player's own: it plays only under a signed-in player's own grant, and its state is theirs alone.
    if (who.via !== 'oauth' || !who.playerId) return bad(`${name} needs a signed-in player: connect with your own account, so your BAR stays private to you`)
    const game = typeof args.game === 'string' ? args.game.trim() : ''
    const { GAME_ID } = await import('@/lib/cultivation/chat/play')
    if (!GAME_ID.test(game)) return bad('game needs a name of lowercase letters, digits and dashes, up to 48, e.g. `dinner`')
    const play = await import('@/lib/cultivation/chat/store')
    if (name === 'play_read') {
      const a = await play.playReadFor(who.playerId, game, typeof args.text === 'string' ? args.text : undefined)
      return 'error' in a ? bad(a.error) : ok(a)
    }
    if (typeof args.say !== 'string') return bad('play_say needs say: the number of a move play_read offered')
    if (typeof args.digest !== 'string') return bad('play_say needs digest: the state the player saw, from play_read')
    const a = await play.playSayFor(who.playerId, game, args.say, args.digest.trim(), authorStamp(who, byOf(args)))
    if ('error' in a) return bad(a.error)
    return { content: [text(a)], isError: !!a.refused }
  }
  if (name === 'pipeline_status') return pipelineStatusTool(args)
  if (name === 'pipeline_next') return pipelineNextTool(args)
  if (name === 'loop_checks') return loopChecks(args)
  if (name === 'asset_brief') return assetBriefTool(args)
  if (name === 'asset_verify') return assetVerify(args)
  if (name === 'canon_lookup') return canonLookup(args)
  if (name === 'ontology_profile') return ontologyProfileTool(args)
  if (name === 'mechanic_eval') return mechanicEval(args)
  if (name === 'faces_lens') return facesLens(args)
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
    name === 'create_custom_bar' ||
    name === 'propose_bar_cross_link' ||
    name === 'import_custom_bar'
  )
    return who.via === 'lane-token' ? bad('custom BAR tools are not open to a lane token') : (await callCustomBarMcpTool(name, args, who)) ?? bad(`unknown tool: ${name}`)
  if (name === 'list_assets' || name === 'resolve_asset' || name === 'register_asset' || name === 'instantiate_environment')
    return (await callAssetFoundryTool(name, args, authorStamp(who, byOf(args)))) ?? bad(`unknown tool: ${name}`)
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
  if (name === 'put_live_files') return putLiveFiles(args)
  if (name === 'put_content') return putContentTool(args)
  if (name === 'post_ticket') return postTicketTool(args, who)
  if (name === 'lane_availability' || name.startsWith('chatgpt_') || name.startsWith('claude_team_')) return chatgptTool(name, args, who)
  if (name === 'read_live_file') return readLiveFileTool(args)
  if (name === 'resolve_reference') return resolveReferenceTool(args)
  if (name === 'list_live_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try { return ok(await listLiveFiles(game)) } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_live_file') return revertLiveFileTool(args)
  if (name === 'remove_live_file') return removeLiveFileTool(args)
  if (name === 'put_kit_files') return putKitFiles(args)
  if (name === 'read_kit_file') return readKitFileTool(args)
  if (name === 'list_kit_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try { return ok(await listKitFiles(game)) } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_kit_file') return revertKitFileTool(args)
  if (name === 'remove_kit_file') return removeKitFileTool(args)
  if (name === 'whoami') {
    return ok({
      board: 'council',
      server: SERVER_NAME,
      version: SERVER_VERSION,
      endpoint: '/api/mcp',
      store: 'bars-engine',
      signedInVia: who.via,
      ...(who.via === 'oauth' ? { player: who.playerId, client: who.clientId, scope: who.scope } : {}),
      // The client's hash is what CHATGPT_LANE_CLIENT_SHA256 / CLAUDE_TEAM_LANE_CLIENT_SHA256 hold, so a session can read the
      // values that would allowlist it. The client id itself is shown above only to the caller that holds it.
      ...(who.via === 'oauth' ? { clientSha256: (await import('@/lib/work/chatgpt-lane')).clientSha256(who.clientId) } : {}),
      // Lane authority is the allowlist, not the client's own name: an OAuth connector that is on no lane's list reads null.
      workLane: await (async () => {
        const L = await import('@/lib/work/chatgpt-lane')
        const grant = (['chatgpt', 'claude-team'] as const).map((l) => L.laneGrant(l, who)).find(Boolean)
        return grant ? { lane: grant.lane, capabilities: L.CHATGPT_CAPABILITIES } : null
      })(),
      deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
      tools: [...TOOLS.filter((t) => toolAllowedForWho(who, t.name)), ...(executionGrant(who) ? BOX_TOOLS : []), ...(kaggleGrant(who) ? KAGGLE_TOOLS : [])].map((t) => t.name),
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
async function lookTool(name: string, args: Record<string, unknown>, params: Record<string, unknown>): Promise<AppResult | null> {
  const secret = process.env.COUNCIL_MENU_TOKEN ?? ''
  if (name === 'show_look') return showLook(args)
  if (name === 'answer_look') return answerLook(args)
  if (name === 'ask_look') return askLook(args, params, secret)
  if (name === 'remove_live_file') return confirmRemove(args, params, secret)
  return null
}

/**
 * @route POST /api/mcp
 * @entity SYSTEM
 * @description The Council Board's MCP server, Streamable HTTP with JSON answers: post_rows, read_rows, put_picture,
 *   find_records, read_picture, list_pictures, post_board_docs, read_answers, list_open, check_visible, list_tickets, post_ticket, steer_ticket, amend_ticket, close_ticket, put_content,
 *   close_read, close_say, play_read, play_say (the core loop played in chat), farm_world_change, farm_world_read, whoami, the look card (show_look, answer_look, ask_look; resources/read draws it), the live game files (put_live_files, read_live_file,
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
export async function POST(req: NextRequest) {
  const who = authenticate(req)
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

  // A 2026-07-28 request names its version in params._meta and the MCP-Protocol-Version header; an older client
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
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: SERVER_NAME, title: 'Council Board', version: SERVER_VERSION } },
        instructions: INSTRUCTIONS,
        ...CACHE,
      })
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0]
      return rpcResult(id, {
        protocolVersion,
        capabilities: CAPABILITIES,
        serverInfo: { name: SERVER_NAME, title: 'Council Board', version: SERVER_VERSION },
        instructions: INSTRUCTIONS,
      })
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return new NextResponse(null, { status: 202, headers: NO_STORE })
    case 'ping': // removed in 2026-07-28; kept for older clients
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: [...TOOLS.filter((t) => toolAllowedForWho(who, t.name)), ...(executionGrant(who) ? BOX_TOOLS : []), ...(kaggleGrant(who) ? KAGGLE_TOOLS : [])], cacheScope: 'private', ttlMs: 0 })
    case 'tools/call': {
      const rawName = params.name
      const name = typeof rawName === 'string' ? rawName : ''
      const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {}
      if (!name) return rpcError(id, -32602, 'tools/call needs the tool name', missing)
      // Enforced before any handler runs, the look card's included: a read-only grant reaches the read tools only.
      if (!toolAllowedForWho(who, LEGACY_TOOL_NAMES[name] ?? name))
        return NextResponse.json(
          { jsonrpc: '2.0', id, error: { code: -32003, message: who.via === 'lane-token'
            ? `${name} is not open to a lane token; a lane token calls the work loop tools for its own lane and read tools only`
            : `${name} writes to the board; this connection is read-only (scope ${SCOPE_READ})` } },
          { status: 403, headers: { ...NO_STORE, 'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${SCOPE}", resource_metadata="${resourceMetadataUrl()}"` } },
        )
      const look = await lookTool(name, args, params)
      if (look) return rpcResult(id, look)
      const result = await callTool(name, args, who)
      return rpcResult(id, { content: result.content, isError: result.isError })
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
 * @energyCost 0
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
 * @energyCost 0
 * @dimensions WHO:agent, WHAT:SYSTEM, WHERE:council board, ENERGY:0
 * @relationships SYSTEM (board store)
 * @example DELETE /api/mcp
 * @agentDiscoverable false
 */
export function DELETE() {
  return NextResponse.json(
    { error: 'POST only: this MCP server keeps no session' },
    { status: 405, headers: { ...NO_STORE, Allow: 'POST' } },
  )
}
