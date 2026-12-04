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
import { executionGrant, executionTool } from '@/lib/work/execution-access'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { givenToken, tokenMatches } from '@/lib/council/token'
import { oauthConfigured, resourceMetadataUrl, SCOPE, SCOPE_READ, toolAllowedFor, verifyAccessToken } from '@/lib/mcp-oauth'
import { createHash } from 'node:crypto'
import { sessionWrite, type SessionDoc } from '@/lib/board/session-write'
import { closeTicket, steerTicket } from '@/lib/work/queue'
import { postChatTicket } from '@/lib/work/chat-ticket'
import { MAX_CONTENT_FILES, putContent } from '@/lib/board/put-content'
import { findDocs, findResearch, latestDoc, listResearchReferences } from '@/lib/board/store'
import type { DocMatch } from '@/lib/board/find-docs'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, MODEL_TYPE, publishFoundryEvidence, verifiedReference }
  from '@/lib/board/foundry-images'
import { readFoundryAttachment } from '@/lib/board/foundry-attachments'
import { decodePicture, valueAt } from '@/lib/board/pictures'
import { checkVisible, listOpen, readAnswers } from '@/lib/board/mcp-reads'
import { closeRead, closeSay } from '@/lib/close/chat'
import { LOOK_RESOURCE, LOOK_TOOLS, answerLook, askLook, confirmRemove, readLookResource, showLook, type AppResult }
  from '@/lib/board/look-app/look'
import { isText, listLiveFiles, livePathError, liveUrl, putLiveFile, readLiveFile, removeLiveFile, revertLiveFile, type PutResult } from '@/lib/live/store'
import { MAX_PICTURE_BYTES, listPictures, liftInlinePictures, readPictureBytes, shaFromUrl, storePicture, type StoredPicture }
  from '@/lib/board/picture-store'
import { listSkills, readSkillFile, skillEntry, parseSkillUri, SERVED } from '@/lib/mcp/skills'
import { bookQuests, listBooks } from '@/lib/mcp/book-quests'
import {
  assetBrief, canonBlock, evaluateMechanic, faceLens, nextLines, ontologyProfile, pipelineNext, pipelineStatus,
  readLoop, refusalLines, statusLines, verifyRound,
} from '@/lib/board/pipeline'
import { callSpriteTool, SPRITE_TOOLS } from '@/lib/wa/sprite-tools'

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
    + "question needs faces, q and options (each with v and label), a term needs term and plain, a cause needs desc, a "
    + 'battle needs name and rounds. A row\'s id is its docId, never a field. An inline `data:image` picture in '
    + '`still`, `image_url`, `files[].src` or `examples[].src` is stored first and the row keeps its link.',
  additionalProperties: true,
}

const BOX_TOOLS = [
  {name:'box_capabilities',description:'Read approved Box execution capabilities.',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:true}},
  {name:'box_exec',description:'Submit an approved exact-revision isolated Python job.',inputSchema:{type:'object',additionalProperties:false,properties:{repository:{type:'string'},commit:{type:'string'},profile:{type:'string'},argv:{type:'array',items:{type:'string'}},cwd:{type:'string'},timeout:{type:'integer'},idempotencyKey:{type:'string'}},required:['repository','commit','profile','argv','cwd','timeout','idempotencyKey']},annotations:{readOnlyHint:false}},
  ...['box_status','box_logs'].map(name=>({name,description:'Read your execution state and terminal receipt.',inputSchema:{type:'object',properties:{jobId:{type:'string'}},required:['jobId']},annotations:{readOnlyHint:true}})),
]

const TOOLS = [
  {
    name: 'post_rows',
    title: 'Post Council Board rows',
    description: 'Post rows to the Council Board, one document per row, lifting any inline picture to a stored link. '
      + 'The board shows them at its next load, and no pull request carries them. A row that fails the row rule or the '
      + 'picture gate is refused with its reason.',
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
      properties: { barId: { type: 'string', pattern: '^la1a-bar-[a-z-]+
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
    description: 'Answer one stored picture as image content, by its sha256 or by the row and field that names it, so a '
      + 'client can look at the frame instead of trusting a link.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace: { type: 'string', enum: ['stills', 'private-reference'], description: 'Use private-reference for a Foundry receipt hash.' },
        sha: { type: 'string', description: 'The sha256, or the board URL that names it.' },
        docId: { type: 'string', description: 'A row or step ID, or the visual reference ID when namespace is private-reference.' },
        field: { type: 'string', description: 'The field that holds it, e.g. `still`.' },
        collection: { type: 'string', description: '`rows` unless given.' },
        type: { type: 'string', description: 'The mime type, when the store does not hold one.' },
      },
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
      + 'Filter by `lane` (claude, freebuff, deepai) and `state` (ready, claimed, held, done, failed).',
    inputSchema: {
      type: 'object',
      properties: { lane: { type: 'string' }, state: { type: 'string' } },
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
    description: 'Answer one canon/mechanics file or one rule in canon/play-canon.md: its rule, the words he is quoted '
      + 'saying, the ask that remains, and the file:line it came from.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: '`lading-seal`, or a rule\'s title, e.g. `Hard magic`.' } },
      required: ['name'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'steer_ticket',
    title: 'Steer a ticket to another lane',
    description: 'The same move as the harbour page\'s lantern drag (POST /api/work/:id/steer), written to the store at '
      + 'once: send a ready or held ticket to the lane `lane` (claude, freebuff, deepai), or pass `hold` to hold it back. '
      + 'A claimed ticket is its crew\'s and is refused, and so is a lane whose lamp is out: hold the ticket or send it '
      + 'to a lit lane.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        lane: { type: 'string', description: 'claude, freebuff, deepai, or hold.' } },
      required: ['id', 'lane'],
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
        result: { type: 'string', description: 'The pull request link, the look row, or one line saying no code was needed.' } },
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
      + 'ruling or no source is refused, and so is a second one with the same ruling, source and title.',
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
      },
      required: ['title', 'brief', 'ruling', 'source'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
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
    name: 'ontology_profile',
    title: 'What a task kind loads',
    description: 'Answer a load profile from ontology/manifest.yaml and the eleven design-ontology fields the stage owes.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', description: 'e.g. `game_design` or `council_deliberation`.' } },
      required: ['kind'],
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
    name: 'whoami',
    title: 'Which board this key reaches',
    description: 'Name the board, the server, the deployment and the tools, so a client can prove its key works.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  ...LOOK_TOOLS,
  ...SPRITE_TOOLS,
]

type Principal = { via: 'council-token' } | { via: 'oauth'; playerId: string; clientId: string; scope: typeof SCOPE | typeof SCOPE_READ }

/** The council token and a `council` grant read and write; a `council:read` grant reads only. */
const scopeOf = (who: Principal): string => (who.via === 'oauth' ? who.scope : SCOPE)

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
  + 'tall 96x256 sheet and the stock 96x128 one, with the recipe and every source hash, and nothing published.'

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

async function postRows(args: Record<string, unknown>): Promise<ToolResult> {
  const raw = args.docs
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS)
    return bad(`post_rows takes docs: one {docId, data} per row, at least one and at most ${MAX_ROWS}`)
  const writes: SessionDoc[] = []
  const pictures: StoredPicture[] = []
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
    const lifted = await liftInlinePictures(data, { maker: 'mcp' })
    if (lifted.error) return bad(`${docId}: ${lifted.error}`)
    pictures.push(...lifted.pictures)
    writes.push({ collection: 'rows', docId, mode: 'set', data: lifted.data })
  }
  const dry = args.dry === true
  const result = await sessionWrite(db, writes, dry)
  return ok({ board: 'council', dry, ...result, pictures })
}

async function readRows(args: Record<string, unknown>): Promise<ToolResult> {
  const ids = Array.isArray(args.ids)
    ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
    : []
  if (ids.length === 0) return bad('read_rows needs ids: the rows to read')
  const collection = typeof args.collection === 'string' && args.collection.trim() ? args.collection : 'rows'
  const found = await Promise.all(ids.map((id) => latestDoc('council', collection, id)))
  const docs = Object.fromEntries(ids.map((id, i) => [id, found[i]]))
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
  return ok({ board: 'council', collection, docs, ...(didYouMean ? { didYouMean } : {}) })
}

async function findRecords(args: Record<string, unknown>): Promise<ToolResult> {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const collection = str(args.collection) ?? 'records'
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : undefined
  let hits: DocMatch[]
  try {
    hits = await findDocs('council', collection, { query: str(args.query), kind: str(args.kind), status: str(args.status), limit })
  } catch (e) {
    return bad(`find_records could not search ${collection}: ${errText(e)}`)
  }
  return ok({ board: 'council', collection, count: hits.length, hits })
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
  return ok({ references: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null })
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
  if (args.namespace === 'private-reference') {
    if (!/^[0-9a-f]{64}$/i.test(asked)) return bad('A private reference requires its SHA-256.')
    const sha = asked.toLowerCase()
    const docId = typeof args.docId === 'string' ? args.docId.trim() : ''
    if (docId.startsWith('foundry-model-')) {
      return bad('That reference is a 3D model. Read it with read_research_model.')
    }
    if (!docId.startsWith('foundry-image-')) {
      return bad('Supply the visual reference ID as docId.')
    }
    const reference = await latestDoc('council', 'records', docId)
    const hashes = [reference?.original, reference?.published].map(image => (image as { sha?: string } | undefined)?.sha)
    if (reference?.recordType !== 'visual-reference' || !hashes.includes(sha)) {
      return bad('The SHA-256 is not attached to this visual reference.')
    }
    const got = await verifiedReference(sha)
    if (!got) return bad('The private reference was not found.')
    if (got.bytes.length > MAX_PICTURE_BYTES) return bad('This original exceeds the MCP picture limit. Use the published hash or the Council owner download.')
    return { content: [pictureContent(got.bytes, got.type)], isError: false }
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

async function listPicturesTool(args: Record<string, unknown>): Promise<ToolResult> {
  const round = typeof args.round === 'string' && args.round.trim() ? args.round.trim() : undefined
  return ok({ pictures: await listPictures(round) })
}

async function postBoardDocs(args: Record<string, unknown>): Promise<ToolResult> {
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
  const result = await sessionWrite(db, writes, dry)
  return ok({ board: 'council', dry, ...result })
}

async function listTickets(args: Record<string, unknown>): Promise<ToolResult> {
  const lane = typeof args.lane === 'string' && args.lane ? args.lane : undefined
  const state = typeof args.state === 'string' && args.state ? args.state : undefined
  const tickets = await db.workTicket.findMany({ where: { AND: [{ lane, state }, { lane: { not: EXECUTION_LANE } }] }, orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, title: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true, result: true, createdAt: true } })
  return ok({ board: 'council', tickets })
}

async function steerTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.lane !== 'string') return bad('steer_ticket needs id and lane')
  const r = await steerTicket(db, args.id, args.lane, 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes } })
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

async function closeTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.result !== 'string') return bad('close_ticket needs id and result')
  const r = await closeTicket(db, args.id, args.result.slice(0, 2000), 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, result: r.ticket.result } })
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
  const r = await canonBlock(name)
  if (!r.block) return bad(r.error ?? `no canon block named ${name}`)
  return ok(r.block)
}

async function ontologyProfileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const kind = typeof args.kind === 'string' ? args.kind : ''
  const p = await ontologyProfile(kind)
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

async function postTicketTool(args: Record<string, unknown>): Promise<ToolResult> {
  try {
    const r = await postChatTicket(db, args)
    return r.ok ? ok({ board: 'council', ticket: { id: r.id, lane: r.lane, state: r.state } }) : bad(r.error)
  } catch (e) { return bad(errText(e)) }
}

async function putLiveFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (files.length === 0) return bad('put_live_files needs files: [{path, text} or {path, base64}]')
  const by = byOf(args)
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
  return ok({ path, sha: got.entry.sha, type: got.entry.type, at: got.entry.at, url: liveUrl(path),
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
  if (BOX_TOOLS.some(t=>t.name===name)) {
    try { return ok(await executionTool(db,who,name,args)) } catch { return bad('Execution request refused') }
  }
  if (name === 'post_rows') return postRows(args)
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
  if (name === 'post_board_docs') return postBoardDocs(args)
  if (name === 'list_tickets') return listTickets(args)
  if (name === 'steer_ticket') return steerTool(args)
  if (name === 'farm_world_change' || name === 'farm_world_read') return farmWorldTool(name, args)
  if (name === 'close_ticket') return closeTool(args)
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
  if (name === 'close_read') return ok(await closeRead(db, typeof args.date === 'string' ? args.date : undefined))
  if (name === 'close_say') {
    if (typeof args.say !== 'string' || !args.say.trim()) return bad('close_say needs say: what he replies at this step')
    return ok(await closeSay(db, args.say, typeof args.date === 'string' ? args.date : undefined))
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
  // The character manufacturing's three: the parts a character is built from, one part's own sheet, and one composition.
  if (name === 'list_sprite_parts' || name === 'read_sprite_part' || name === 'compose_sprite')
    return (await callSpriteTool(name, args)) ?? bad(`unknown tool: ${name}`)
  if (name === 'put_live_files') return putLiveFiles(args)
  if (name === 'put_content') return putContentTool(args)
  if (name === 'post_ticket') return postTicketTool(args)
  if (name === 'read_live_file') return readLiveFileTool(args)
  if (name === 'list_live_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try { return ok(await listLiveFiles(game)) } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_live_file') return revertLiveFileTool(args)
  if (name === 'remove_live_file') return removeLiveFileTool(args)
  if (name === 'whoami') {
    return ok({
      board: 'council',
      server: SERVER_NAME,
      version: SERVER_VERSION,
      endpoint: '/api/mcp',
      store: 'bars-engine',
      signedInVia: who.via,
      ...(who.via === 'oauth' ? { player: who.playerId, client: who.clientId, scope: who.scope } : {}),
      deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
      tools: [...TOOLS.filter((t) => toolAllowedFor(scopeOf(who), t.name)), ...(executionGrant(who) ? BOX_TOOLS : [])].map((t) => t.name),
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
 *   find_records, read_picture, list_pictures, post_board_docs, read_answers, list_open, check_visible, list_tickets, post_ticket, steer_ticket, close_ticket, put_content,
 *   close_read, close_say, farm_world_change, farm_world_read, whoami, the look card (show_look, answer_look, ask_look; resources/read draws it), the live game files (put_live_files, read_live_file,
 *   list_live_files, revert_live_file, remove_live_file), and the pipeline door's nine (pipeline_status, pipeline_next, loop_checks,
 *   asset_brief, asset_verify, canon_lookup, ontology_profile, mechanic_eval, faces_lens), shaman_intake, and the
 *   library's quests, read only (list_books, book_quests), and the character manufacturing's three (list_sprite_parts,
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
      return rpcResult(id, { tools: [...TOOLS.filter((t) => toolAllowedFor(scopeOf(who), t.name)), ...(executionGrant(who) ? BOX_TOOLS : [])], cacheScope: 'private', ttlMs: 0 })
    case 'tools/call': {
      const rawName = params.name
      const name = typeof rawName === 'string' ? rawName : ''
      const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {}
      if (!name) return rpcError(id, -32602, 'tools/call needs the tool name', missing)
      // Enforced before any handler runs, the look card's included: a read-only grant reaches the read tools only.
      if (!toolAllowedFor(scopeOf(who), LEGACY_TOOL_NAMES[name] ?? name))
        return NextResponse.json(
          { jsonrpc: '2.0', id, error: { code: -32003, message: `${name} writes to the board; this connection is read-only (scope ${SCOPE_READ})` } },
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
, maxLength: 80 } },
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
    description: 'Answer one stored picture as image content, by its sha256 or by the row and field that names it, so a '
      + 'client can look at the frame instead of trusting a link.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace: { type: 'string', enum: ['stills', 'private-reference'], description: 'Use private-reference for a Foundry receipt hash.' },
        sha: { type: 'string', description: 'The sha256, or the board URL that names it.' },
        docId: { type: 'string', description: 'A row or step ID, or the visual reference ID when namespace is private-reference.' },
        field: { type: 'string', description: 'The field that holds it, e.g. `still`.' },
        collection: { type: 'string', description: '`rows` unless given.' },
        type: { type: 'string', description: 'The mime type, when the store does not hold one.' },
      },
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
      + 'Filter by `lane` (claude, freebuff, deepai) and `state` (ready, claimed, held, done, failed).',
    inputSchema: {
      type: 'object',
      properties: { lane: { type: 'string' }, state: { type: 'string' } },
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
    description: 'Answer one canon/mechanics file or one rule in canon/play-canon.md: its rule, the words he is quoted '
      + 'saying, the ask that remains, and the file:line it came from.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: '`lading-seal`, or a rule\'s title, e.g. `Hard magic`.' } },
      required: ['name'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'steer_ticket',
    title: 'Steer a ticket to another lane',
    description: 'The same move as the harbour page\'s lantern drag (POST /api/work/:id/steer), written to the store at '
      + 'once: send a ready or held ticket to the lane `lane` (claude, freebuff, deepai), or pass `hold` to hold it back. '
      + 'A claimed ticket is its crew\'s and is refused, and so is a lane whose lamp is out: hold the ticket or send it '
      + 'to a lit lane.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        lane: { type: 'string', description: 'claude, freebuff, deepai, or hold.' } },
      required: ['id', 'lane'],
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
        result: { type: 'string', description: 'The pull request link, the look row, or one line saying no code was needed.' } },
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
      + 'ruling or no source is refused, and so is a second one with the same ruling, source and title.',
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
      },
      required: ['title', 'brief', 'ruling', 'source'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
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
    name: 'ontology_profile',
    title: 'What a task kind loads',
    description: 'Answer a load profile from ontology/manifest.yaml and the eleven design-ontology fields the stage owes.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', description: 'e.g. `game_design` or `council_deliberation`.' } },
      required: ['kind'],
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
    name: 'whoami',
    title: 'Which board this key reaches',
    description: 'Name the board, the server, the deployment and the tools, so a client can prove its key works.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  ...LOOK_TOOLS,
  ...SPRITE_TOOLS,
]

type Principal = { via: 'council-token' } | { via: 'oauth'; playerId: string; clientId: string; scope: typeof SCOPE | typeof SCOPE_READ }

/** The council token and a `council` grant read and write; a `council:read` grant reads only. */
const scopeOf = (who: Principal): string => (who.via === 'oauth' ? who.scope : SCOPE)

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
  + 'tall 96x256 sheet and the stock 96x128 one, with the recipe and every source hash, and nothing published.'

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

async function postRows(args: Record<string, unknown>): Promise<ToolResult> {
  const raw = args.docs
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS)
    return bad(`post_rows takes docs: one {docId, data} per row, at least one and at most ${MAX_ROWS}`)
  const writes: SessionDoc[] = []
  const pictures: StoredPicture[] = []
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
    const lifted = await liftInlinePictures(data, { maker: 'mcp' })
    if (lifted.error) return bad(`${docId}: ${lifted.error}`)
    pictures.push(...lifted.pictures)
    writes.push({ collection: 'rows', docId, mode: 'set', data: lifted.data })
  }
  const dry = args.dry === true
  const result = await sessionWrite(db, writes, dry)
  return ok({ board: 'council', dry, ...result, pictures })
}

async function readRows(args: Record<string, unknown>): Promise<ToolResult> {
  const ids = Array.isArray(args.ids)
    ? args.ids.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_IDS)
    : []
  if (ids.length === 0) return bad('read_rows needs ids: the rows to read')
  const collection = typeof args.collection === 'string' && args.collection.trim() ? args.collection : 'rows'
  const found = await Promise.all(ids.map((id) => latestDoc('council', collection, id)))
  const docs = Object.fromEntries(ids.map((id, i) => [id, found[i]]))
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
  return ok({ board: 'council', collection, docs, ...(didYouMean ? { didYouMean } : {}) })
}

async function findRecords(args: Record<string, unknown>): Promise<ToolResult> {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const collection = str(args.collection) ?? 'records'
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : undefined
  let hits: DocMatch[]
  try {
    hits = await findDocs('council', collection, { query: str(args.query), kind: str(args.kind), status: str(args.status), limit })
  } catch (e) {
    return bad(`find_records could not search ${collection}: ${errText(e)}`)
  }
  return ok({ board: 'council', collection, count: hits.length, hits })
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
  return ok({ references: matches.slice(0, limit), nextOffset: matches.length > limit ? offset + limit : null })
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
  if (args.namespace === 'private-reference') {
    if (!/^[0-9a-f]{64}$/i.test(asked)) return bad('A private reference requires its SHA-256.')
    const sha = asked.toLowerCase()
    const docId = typeof args.docId === 'string' ? args.docId.trim() : ''
    if (docId.startsWith('foundry-model-')) {
      return bad('That reference is a 3D model. Read it with read_research_model.')
    }
    if (!docId.startsWith('foundry-image-')) {
      return bad('Supply the visual reference ID as docId.')
    }
    const reference = await latestDoc('council', 'records', docId)
    const hashes = [reference?.original, reference?.published].map(image => (image as { sha?: string } | undefined)?.sha)
    if (reference?.recordType !== 'visual-reference' || !hashes.includes(sha)) {
      return bad('The SHA-256 is not attached to this visual reference.')
    }
    const got = await verifiedReference(sha)
    if (!got) return bad('The private reference was not found.')
    if (got.bytes.length > MAX_PICTURE_BYTES) return bad('This original exceeds the MCP picture limit. Use the published hash or the Council owner download.')
    return { content: [pictureContent(got.bytes, got.type)], isError: false }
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

async function listPicturesTool(args: Record<string, unknown>): Promise<ToolResult> {
  const round = typeof args.round === 'string' && args.round.trim() ? args.round.trim() : undefined
  return ok({ pictures: await listPictures(round) })
}

async function postBoardDocs(args: Record<string, unknown>): Promise<ToolResult> {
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
  const result = await sessionWrite(db, writes, dry)
  return ok({ board: 'council', dry, ...result })
}

async function listTickets(args: Record<string, unknown>): Promise<ToolResult> {
  const lane = typeof args.lane === 'string' && args.lane ? args.lane : undefined
  const state = typeof args.state === 'string' && args.state ? args.state : undefined
  const tickets = await db.workTicket.findMany({ where: { AND: [{ lane, state }, { lane: { not: EXECUTION_LANE } }] }, orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, title: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true, result: true, createdAt: true } })
  return ok({ board: 'council', tickets })
}

async function steerTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.lane !== 'string') return bad('steer_ticket needs id and lane')
  const r = await steerTicket(db, args.id, args.lane, 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes } })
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

async function closeTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.result !== 'string') return bad('close_ticket needs id and result')
  const r = await closeTicket(db, args.id, args.result.slice(0, 2000), 'mcp')
  if (!r.ok) return bad(r.error)
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, result: r.ticket.result } })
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
  const r = await canonBlock(name)
  if (!r.block) return bad(r.error ?? `no canon block named ${name}`)
  return ok(r.block)
}

async function ontologyProfileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const kind = typeof args.kind === 'string' ? args.kind : ''
  const p = await ontologyProfile(kind)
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

async function postTicketTool(args: Record<string, unknown>): Promise<ToolResult> {
  try {
    const r = await postChatTicket(db, args)
    return r.ok ? ok({ board: 'council', ticket: { id: r.id, lane: r.lane, state: r.state } }) : bad(r.error)
  } catch (e) { return bad(errText(e)) }
}

async function putLiveFiles(args: Record<string, unknown>): Promise<ToolResult> {
  const files = Array.isArray(args.files) ? args.files.slice(0, MAX_LIVE_FILES) : []
  if (files.length === 0) return bad('put_live_files needs files: [{path, text} or {path, base64}]')
  const by = byOf(args)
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
  return ok({ path, sha: got.entry.sha, type: got.entry.type, at: got.entry.at, url: liveUrl(path),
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
  if (BOX_TOOLS.some(t=>t.name===name)) {
    try { return ok(await executionTool(db,who,name,args)) } catch { return bad('Execution request refused') }
  }
  if (name === 'post_rows') return postRows(args)
  if (name === 'search_research') return searchResearch(args)
  if (name === 'list_research_references') return listResearchImages(args)
  if (name === 'read_research_model') return readResearchModel(args)
  if (name === 'register_existing_bible_reference') return registerExistingBibleReference(args)
  if (name === 'publish_research_image') return publishResearchImage(args)
  if (name === 'read_rows') return readRows(args)
  if (name === 'find_records') return findRecords(args)
  if (name === 'put_picture') return putPicture(args)
  if (name === 'read_picture') return readPicture(args)
  if (name === 'list_pictures') return listPicturesTool(args)
  if (name === 'post_board_docs') return postBoardDocs(args)
  if (name === 'list_tickets') return listTickets(args)
  if (name === 'steer_ticket') return steerTool(args)
  if (name === 'farm_world_change' || name === 'farm_world_read') return farmWorldTool(name, args)
  if (name === 'close_ticket') return closeTool(args)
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
  if (name === 'close_read') return ok(await closeRead(db, typeof args.date === 'string' ? args.date : undefined))
  if (name === 'close_say') {
    if (typeof args.say !== 'string' || !args.say.trim()) return bad('close_say needs say: what he replies at this step')
    return ok(await closeSay(db, args.say, typeof args.date === 'string' ? args.date : undefined))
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
  // The character manufacturing's three: the parts a character is built from, one part's own sheet, and one composition.
  if (name === 'list_sprite_parts' || name === 'read_sprite_part' || name === 'compose_sprite')
    return (await callSpriteTool(name, args)) ?? bad(`unknown tool: ${name}`)
  if (name === 'put_live_files') return putLiveFiles(args)
  if (name === 'put_content') return putContentTool(args)
  if (name === 'post_ticket') return postTicketTool(args)
  if (name === 'read_live_file') return readLiveFileTool(args)
  if (name === 'list_live_files') {
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim() : undefined
    try { return ok(await listLiveFiles(game)) } catch (e) { return bad(errText(e)) }
  }
  if (name === 'revert_live_file') return revertLiveFileTool(args)
  if (name === 'remove_live_file') return removeLiveFileTool(args)
  if (name === 'whoami') {
    return ok({
      board: 'council',
      server: SERVER_NAME,
      version: SERVER_VERSION,
      endpoint: '/api/mcp',
      store: 'bars-engine',
      signedInVia: who.via,
      ...(who.via === 'oauth' ? { player: who.playerId, client: who.clientId, scope: who.scope } : {}),
      deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null,
      tools: [...TOOLS.filter((t) => toolAllowedFor(scopeOf(who), t.name)), ...(executionGrant(who) ? BOX_TOOLS : [])].map((t) => t.name),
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
 *   find_records, read_picture, list_pictures, post_board_docs, read_answers, list_open, check_visible, list_tickets, post_ticket, steer_ticket, close_ticket, put_content,
 *   close_read, close_say, farm_world_change, farm_world_read, whoami, the look card (show_look, answer_look, ask_look; resources/read draws it), the live game files (put_live_files, read_live_file,
 *   list_live_files, revert_live_file, remove_live_file), and the pipeline door's nine (pipeline_status, pipeline_next, loop_checks,
 *   asset_brief, asset_verify, canon_lookup, ontology_profile, mechanic_eval, faces_lens), shaman_intake, and the
 *   library's quests, read only (list_books, book_quests), and the character manufacturing's three (list_sprite_parts,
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
      return rpcResult(id, { tools: [...TOOLS.filter((t) => toolAllowedFor(scopeOf(who), t.name)), ...(executionGrant(who) ? BOX_TOOLS : [])], cacheScope: 'private', ttlMs: 0 })
    case 'tools/call': {
      const rawName = params.name
      const name = typeof rawName === 'string' ? rawName : ''
      const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {}
      if (!name) return rpcError(id, -32602, 'tools/call needs the tool name', missing)
      // Enforced before any handler runs, the look card's included: a read-only grant reaches the read tools only.
      if (!toolAllowedFor(scopeOf(who), LEGACY_TOOL_NAMES[name] ?? name))
        return NextResponse.json(
          { jsonrpc: '2.0', id, error: { code: -32003, message: `${name} writes to the board; this connection is read-only (scope ${SCOPE_READ})` } },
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
