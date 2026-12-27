import { MOVES } from '@/lib/board/move-log'
import { MAX_CONTENT_FILES } from '@/lib/board/put-content'
import { LOOK_TOOLS } from '@/lib/board/look-app/look'
import { SPRITE_TOOLS } from '@/lib/wa/sprite-tools'
import { FOUNDRY_TOOLS } from '@/lib/mcp/foundry-tools'
import { FOUNDRY_FILE_TOOLS } from '@/lib/mcp/foundry-file-tools'
import { ASSET_FOUNDRY_TOOLS } from '@/lib/mcp/asset-foundry-tools'
import { LEDGER_MCP_TOOLS } from '@/lib/mcp/ledger-tools'
import { LOOP_READ_TOOLS, LOOP_TOOLS } from '@/lib/mcp/loop-tools'
import { CUSTOM_BAR_MCP_TOOLS } from '@/lib/mcp/custom-bars'
import { BAR_QUERY_TOOLS } from '@/lib/mcp/bar-query'

export const MAX_LIVE_FILES = 50
export const MAX_ROWS = 100
export const MAX_IDS = 50
export const MAX_DOCS = 50

export const STRAND = {
  type: 'string',
  description: "The strand's name, as council/loops/<strand>.json carries it, e.g. `hand-grip`.",
}

export const ROW_DATA = {
  type: 'object',
  description: "One row: kind is its board list (positions, questions, terms, causes, battles); pass names the pass that "
    + 'posted it; lane names the environment that posted it; then the list\'s fields — a position needs faces and pos, a '
    + "question needs faces, q and options (each with v and label), a term needs term and plain, a cause needs desc and ontology (mark, alarm, ticket, record or lesson), a "
    + 'battle needs name and rounds. A row\'s id is its docId, never a field. An inline `data:image` picture in '
    + '`still`, `image_url`, `files[].src` or `examples[].src` is stored first and the row keeps its link.',
  additionalProperties: true,
}

/** The typed practice invocation (src/lib/work/practice-gate.ts), named in one line: the tool list has a size budget and the gate's parser checks the shape. */
const PRACTICE_SCHEMA = { type: 'object', description: 'Optional: {move, mode: observation|execution, recovered?, receipt?, blocker?}' }

export const TOOLS = [
  {
    name: 'post_rows',
    title: 'Post Council Board rows',
    description: 'Post rows to the Council Board, one document per row, lifting any inline picture to a stored link. '
      + 'The board shows them at its next load, and no pull request carries them. A row that fails the row rule or the '
      + 'picture gate is refused with its reason. A look replaces older looks by `supersedes`: a list of row ids (the old '
      + '`replaces` is read as the same thing). A look with no `supersedes` replaces the open looks of its strand (`<stem>-look-N`, '
      + 'lower N); `supersedes: []` posts a parallel look. The answer names each replaced look, his answer and note on it, and '
      + 'what to carry into the new look: carry them before you stop. A question he answered keeps its words: a new question takes '
      + 'a new id. A `ship-batch-<n>` question needs the stored pass `ship-batch-read-<n>` with the same `batch`, and its `carrier`. '
      + '`carrier` on a question names the ticket that carries out his answer: the answer wakes it and files no new ticket.',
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
      + 'under 3 MB decoded, as png, jpeg, gif or webp. With from, it copies a picture the store already holds.',
    inputSchema: {
      type: 'object',
      properties: {
        data: { type: 'string', description: 'The picture as base64, or as a data:image/...;base64 URI.' },
        from: {
          type: 'string',
          description: 'Instead of data: a picture the store already holds (a foundry-image- ID, a stills URL or a sha256). '
            + 'The server copies its bytes onto the stills path, hash checked, so they never pass through you. '
            + 'Copy a private crop only when Wendell has ruled that it may be downloaded by exact link.',
        },
        type: { type: 'string', description: 'image/png, image/jpeg, image/gif or image/webp; read from a data URI when absent.' },
        round: { type: 'string', description: 'The stills round it belongs to, e.g. `2026-11-12-farm-build-1`.' },
        maker: { type: 'string', description: 'The thread or lane that made it.' },
        path: {
          type: 'string',
          description: 'Optional repo path under council/callsheets/stills/; a path holding /refs/ goes to the private refs '
            + 'namespace instead of /board/stills.',
        },
      },
      required: [],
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
      + 'options; never to answer on his behalf, from a recommendation, or from an earlier chat. A save needs '
      + '`artifactShown: true` (you drew the row with show_look first) and `quotedAuthority` (his exact words). Only his '
      + 'own sign-in saves: an agent token or another player is refused. It refuses an option the row does not list, a row he already '
      + 'answered and a settled row. `dry: true` checks and writes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The question row id, e.g. `pydantic-byte-checks-where-1`.' },
        choice: { type: 'string', description: 'The option he picked, by its `v` (e.g. `A`).' },
        steer: { type: 'string', maxLength: 2000, description: 'His note, in his words. Optional beside a choice.' },
        artifactShown: { type: 'boolean', description: 'true only after show_look drew this row for him in this chat. Needed to save.' },
        quotedAuthority: { type: 'string', maxLength: 2000, description: 'His exact words authorizing this answer. Needed to save.' },
        via: { type: 'string', maxLength: 200, description: 'chat:<client>. Left out, the server names the client.' },
        dry: { type: 'boolean', description: 'true checks the answer against the row and writes nothing.' },
      },
      required: ['id'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'pipeline_next',
    title: 'The next gate',
    description: 'Answer the one stage a strand moves to next: its gate and the command that runs it. With no strand, '
      + 'answer the whole pipeline from council/pipeline.yaml: every stage in order with its owners, what it produces, '
      + 'its gate, and where it goes on a pass or a fail.',
    inputSchema: {
      type: 'object',
      properties: { strand: STRAND },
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
    description: 'Send a ready or held ticket to `lane`, or pass `hold`; `breakdown` (a campaign of five move quests, each held until the one before is done); `unbounce` (make the move an auto-held ticket\'s bounce calls for); or `split` (a concept ticket in the image lane, this ticket held as the build). A ticket that needs an image model is refused by other lanes. A claimed ticket and a lane whose lamp is out are refused. A steer or unhold also answers `followup`, an offer only.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        lane: { type: 'string', description: 'claude, freebuff, deepai, zo, calrunian, chatgpt, claude-team, gemini, hold, split, breakdown or unbounce. A steer to calrunian or chatgpt makes it the ticket\'s only lane; claude-team and gemini are claimed only by a session signed in to that lane\'s own allowlisted identity.' },
        waitsOn: { type: 'array', items: { type: 'string' }, description: 'With hold: ticket:, record:, row: or goal: ids it waits on. A hold needs this or holdReason.' },
        holdReason: { type: 'string', description: 'With hold and no blocker: owner-choice, no-worker, retry-limit or run-failed.' } },
      required: ['id', 'lane'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'amend_ticket',
    title: 'Amend a ticket\'s contract',
    description: 'Repair the contract of a ready or held ticket in place (POST /api/work/:id/amend): set `repo`, `files`, `done`, `goal`, '
      + '`parent` and/or `campaign` without filing a new ticket. The id, his ruling, the source and the rows stay; each change is '
      + 'logged in basis.amendments with who, when, why and old and new values. A claimed, done or failed ticket is refused, and so is a bad '
      + 'repo (owner/name), an empty files list, an absolute path or "..", or an unknown field. Binding a parent or campaign, replacing a resolving goal, or correcting the title or brief needs `authority` (his words and where he said them). '
      + 'The answer\'s `alignment` is what the next claim will read. A repeat changes nothing (`changed: false`).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        repo: { type: 'string', description: 'owner/name, e.g. `johnair01/bars-engine`.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Repo-relative paths a lane may change.' },
        done: { type: 'string', description: 'One sentence a check can test, saying when the work is done.' },
        goal: { type: 'string', description: 'The goal it serves, an open LensGoal id or stable key.' },
        parent: { type: 'string', description: '`ticket:<id>` or `record:<id>`. Needs authority.' },
        campaign: { type: 'string', description: 'The campaign record id, never a LensGoal. Needs authority.' },
        title: { type: 'string', description: 'The corrected title. Needs authority.' },
        brief: { type: 'string', description: 'The corrected brief, whole. Needs authority.' },
        authority: { type: 'object', description: 'Who allowed the change.', properties: {
          ruling: { type: 'string', description: 'The person\'s words, quoted exactly.' }, source: { type: 'string', description: 'Where they said it.' } }, required: ['ruling', 'source'] },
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
    description: 'Shut a held, failed, ready or claimed ticket whose work is already done, which a claim\'s `done` refuses. `result` is the pull request link, the look row, or one line saying no code was needed. Use it as the last step of any work that answered a ticket.',
    inputSchema: {
      type: 'object',
      properties: { leftovers: { type: 'array', items: { type: 'object' }, description: 'What is not done: {ticket: id}, {question: row id}, or one {none: reason}.' }, id: { type: 'string', description: 'The ticket id, from list_tickets.' },
        result: { type: 'string', description: 'The pull request link, the look row, or one line saying no code was needed.' },
        pictures: { type: 'array', items: { type: 'string' }, description: 'Closing a concept-art ticket: the picture ids it produced. They are written onto the build ticket waiting on it, which is how a concept drawn outside the chatgpt lane releases its build.' } },
      required: ['id', 'result', 'leftovers'],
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
    description: 'Write one ready work ticket. Give `ruling`, his words from a chat or thread, or for found work `from`, the ticket whose work turned it up (it keeps that goal and repo, claude lane). A repeat of ruling, source and title is refused. Without repo, files and done it stays out of the Freebuff and DeepAI lanes.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What the ticket is, a few words.' },
        brief: { type: 'string', description: 'What the worker does, written as a `then` line is.' },
        ruling: { type: 'string', description: 'His words, quoted exactly. Leave out only for found work, with `from`.' },
        from: { type: 'string', description: 'Found work, no ruling: the id of the ticket whose work turned this up. Needs by and done.' },
        source: { type: 'string', description: 'With ruling: where he said it, the thread or chat and the message id.' },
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
        needs: { type: 'array', items: { type: 'string' }, description: 'What a lane must hold to start it. `["image"]` means the work is a drawing: it goes to the image lane (chatgpt) whatever `lanes` says, and Claude lanes cannot claim it. Left out, a title naming concept art, key art, a character sheet or style frames counts the same; `[]` says not.' },
        build: { type: 'string', description: 'With concept art: the Claude build that follows, as a `then` line. The ticket becomes two: the concept ticket (image lane) and the build, held until the concept finishes with pictures.' },
        gate: { type: 'string', description: 'With build: `look` (default) holds the build for his approval of the pictures (unhold lifts it); `auto` readies it the moment the pictures exist.' },
      },
      required: ['title', 'brief'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'bar_alignment',
    title: 'Which campaign a BAR serves',
    description: 'Read a BAR record\'s stored campaign alignment: what it declares (aligned with a milestone, or '
      + 'unaligned with a reason), its parent chain up to the campaign, which declared links have an edge, and campaigns '
      + 'its text names with no edge. New BAR records must declare '
      + '`alignment: {status:"aligned", campaign, parent?, milestone, secondary?:[{campaign, evidence}]}` or '
      + '`{status:"unaligned", reason}`; campaign, parent and evidence must be stored records. campaignId and parentId '
      + 'count when they agree with alignment. `native` is the joinable campaign, by exact id or slug: resolved (milestones, quests), or missing, '
      + 'with who may open it and where. A goal-serving ticket is not in a campaign.',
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
      + 'listed in `omitted` rather than bent to fit (for example bar or person nodes; shown_in edges; a quest whose campaign '
      + 'is unnamed). A private node leaves only as a structural receipt: its id, kind, `attrs.redacted` and the sha256 of its body.',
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
    description: 'The live links of one node: what it names (out) and what names it (in). Nodes: '
      + '`row:<id>` (a bare id is a row), `ticket:<id>`, `goal:<id>` (id or stable key), `record:<id>`, `vibeulon:<id>`, '
      + '`person:<player id>`, `pr:owner/repo#n`. Kinds: blocks, serves, supersedes, answers, built_by, parent, posted_in, '
      + 'cites, inherits (record to record), minted_by (vibeulon to BAR), bought (vibeulon to work), held_by '
      + '(vibeulon to person). Rows link from `parent`, `blocks`, `supersedes`, `goal`, `pr`, `pass` and '
      + '`links: [{to, kind}]`. A `record:` node also answers `charge`: whether it counts as a BAR, its charge and vibeulons.',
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
      + 'key, or a campaign as `record:<id>`; with no goal, answer his active goals so you can pick one. Restock and the '
      + 'morning goal pass read this before searching. `bottlenecks` ranks the blockers by what closing each one alone '
      + 'makes ready (`readies`), then by all that waits on it (`reach`), counting the dependencies milestones declare in '
      + 'their bodies; `complete: false` means the lists beside it name something the store could not say.',
    inputSchema: {
      type: 'object',
      properties: { goal: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 40 } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'oracle_route',
    title: 'Route a stuck signal through the oracle',
    description: 'oracle-route-01: a stuck signal plus a three-coin cast and its Retrospective-Three-Coin toss give one hexagram BAR and `nextAtomId`. `input`: targetGoalId, frontier {served, edgesStored, edgesDeclared}, openDecisionIds, activeStuckSignal {gmFace, quadrant, trigger}, deltaNote. `cast`: {hexagramId, seed?, changingLines?, relatingHexagramId?}. `rtcm`: {seed, coins, heads, verdict, confirmed}; under 2 heads it routes nothing. Writes nothing.',
    inputSchema: {
      type: 'object',
      properties: { input: { type: 'object' }, cast: { type: 'object' }, rtcm: { type: 'object' }, targetTicketId: { type: 'string' } },
      required: ['input', 'cast', 'rtcm'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'whats_next',
    title: 'The next deft move',
    description: 'Ask this before saying what comes next. It answers one move for him and one for you from the whole '
      + 'board: your open loop, a hold whose block has cleared, or the ready ticket that unblocks most; and his top open '
      + 'decision. It names what it did not read, and you read that with your own tools. Read only: it claims, lifts and '
      + 'answers nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        by: { type: 'string', description: 'The name you gave work_begin, so your own open loop comes first.' },
        lane: { type: 'string', description: 'The lane whose ready tickets you can claim; claude unless given.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'graph_doctor',
    title: 'Find and repair faults in how work is linked',
    description: 'Find linking faults: a close with no leftovers, a hold with no linked or a finished blocker, a ready ticket still blocked, a blocker with no ticket, ready work with no goal, an open card that reaches no work, and a card that asks about finished work. `stewards` lists each face\'s own. `fix: true` stores missing links and files missing tickets; it never lifts a hold or closes anything. `days` of done work read (default 7).',
    inputSchema: { type: 'object', properties: { fix: { type: 'boolean' }, days: { type: 'integer', minimum: 1, maximum: 90 } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'graph_backfill',
    title: 'Write the links the store already implies',
    description: 'Write the links the store already implies, one pass per call so each fits the 60 s limit. `pass` is '
      + '"docs" (rows and records, the default), "tickets", "live" (live games built by a record) or "depends" (the blocks '
      + 'links record bodies declare; run it after "docs"). Run each pass with no '
      + '`after`, then again with the `next` it answers as `after`, until next is null; then run the next pass. `take` sizes '
      + 'a page (docs 300, tickets and live 500 by default). A second run adds nothing.',
    inputSchema: { type: 'object', properties: {
      pass: { type: 'string', enum: ['docs', 'tickets', 'live', 'depends'] }, after: { type: 'string' }, take: { type: 'integer', minimum: 1, maximum: 1000 } } },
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
    description: 'One call for a charge felt about work: the work (`record:`, `ticket:`, `row:`, `quest:` or a bare id), before '
      + 'and after readings (dissatisfaction and/or satisfaction as [before, after]) and the vector (full, `channel`, or `from` and `to`: '
      + 'fear, anger, sadness, joy, neutrality); for a one-number change give `delta`, `emotion` and `event` only. Disagreeing readings '
      + 'are refused; a repeat of one event and feeling writes nothing and a different amount waits for the player. It answers a BAR '
      + 'citing the work and mints unvested vibeulons for a drop over 2 or a rise (a drop alone gives one), held by the '
      + 'working agent (`person:agent:<name>`) else the player. The work is never rewritten. Dry by default; `dry: false` needs the board owner\'s sign-in.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'The work the shift is about, e.g. `record:aesthetic-bar-ontology-001` or `ticket:cmx...`.' },
        dissatisfaction: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[before, after].' },
        satisfaction: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[before, after].' },
        delta: { type: 'number', description: 'The change exactly as the player gave it, e.g. 3. Needs emotion and event.' },
        emotion: { type: 'string', description: 'The feeling the delta is of, e.g. Triumph, Poignance, Despair.' },
        event: { type: 'string', description: 'The moment the charge was given in, as a node like target, e.g. `record:settlement-recognizes-transformation-001`.' },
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
    description: 'Log one basic move (wakeUp, openUp, cleanUp, growUp, showUp) against its ticket, as a board record that cites it. '
      + 'Only the board owner\'s sign-in writes a felt vibeulon: put a shift in `pendingAward` for them to award with '
      + 'award_vibeulon. Dry by default. The same move, ticket and result on one day is the same record. A live log answers '
      + '`closingRead`, the move\'s charge card: call show_look with its id.',
    inputSchema: {
      type: 'object',
      properties: {
        ticket: { type: 'string', description: 'The ticket id the move served.' },
        move: { type: 'string', enum: [...MOVES] },
        result: { type: 'string', description: 'What the move found or did.' },
        agent: { type: 'string', description: 'The agent logging it. Defaults to claude.' },
        pendingAward: { type: 'object', description: 'A felt shift for the owner to award: dissatisfaction or satisfaction [before, after], and channel or vector.' },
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
      + 'answer what a reading agent would write into each record: a simulated Emotional Alchemy vector in `provenance.charge`, '
      + 'one unvested vibeulon, and the `inherits` links. It gives no vibeulon value until a human reports satisfaction. '
      + 'Wendell or a steward approves the list before anything is written.',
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
    description: 'Answer one ticket whole: title, state, lane, brief, result, basis (with his ruling where a chat ticket keeps one), '
      + 'contract and what it lacks, and its graph links. Use it before working, steering or closing a ticket.',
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
      + 'which revert_live_file brings back. The page runs sandboxed: it cannot use a player\'s sign-in. '
      + 'An .html or .js page whose copy hits the voice scan (scripts/copy-scan.py rules) is refused; pages under <game>/candidate/ are not read.',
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
        ticket: { type: 'string', description: 'The open ticket it serves. Required, except under <game>/candidate/.' },
        inheritance: { type: 'object', description: 'A governed game (orientation or GM encounter) publishes canonical files only with this submission (`<game>/candidate/` needs none; inheritance_check shows gaps): {receiver: your lane, manifestDigest: the pin, sources: [{ref, digest: sha256 of the body you read}], bindings: [{requirement, target: live/<game>/<file> or uaf:<id>@<sha>, sha}], runtime: [{requirement, kind: browser-preflight | motion-frames, pictures: [put_picture sha256]}], artDirection: record id, contracts: [{requirement, contract: the design contract JSON, receipt: the box-signed conformance.json text}] for a character, environment or ui-surface, files: [<game>/<file> published]}.' },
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
        practice: PRACTICE_SCHEMA,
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
    name: 'practice_check',
    title: 'Check a practice',
    description: 'Practice gate dry run.',
    inputSchema: { type: 'object', properties: { practice: PRACTICE_SCHEMA, history: { type: 'array', items: { type: 'object' } } }, required: ['practice'] },
    annotations: { readOnlyHint: true },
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
    description: 'Finish the claimed ticket. Evidence must name a revision, a summary and either commands with their exit status (all zero) or an https link. A concept-art ticket instead takes a summary and evidence.pictures (put_picture ids, checked against the store), no revision; the pictures pass to the waiting build ticket. Writes a receipt naming the lane, principal, revision, commands and context digest. A repeat returns the same receipt. The fence must hold.',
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
    description: 'Every lane with its lamp, deck, live claims and capacity, saying which lanes are interactive sessions and which are unattended workers. The chatgpt, claude-team and gemini lanes report pull-only and their own-identity requirement; a closed session is never counted as a running worker. Read only.',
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
  ...LOOP_READ_TOOLS,
  ...LOOK_TOOLS,
  ...SPRITE_TOOLS,
  ...FOUNDRY_TOOLS,
  ...FOUNDRY_FILE_TOOLS,
  ...ASSET_FOUNDRY_TOOLS,
  ...LEDGER_MCP_TOOLS,
  ...CUSTOM_BAR_MCP_TOOLS,
  ...BAR_QUERY_TOOLS,
  {
    name: 'list_instances_admin', title: 'List native Instances (admin)',
    description: 'Authenticated Council admin only. List Instance identities and domain types; no player names or private BARs.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_instance_admin', title: 'Read native Instance relationships (admin)',
    description: 'Authenticated Council admin only. Read one Instance by exact id or slug, its Campaign IDs, map ID and relationship counts.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', minLength: 1, maxLength: 128 } }, required: ['id'], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_campaign_admin', title: 'Read native Campaign binding (admin)',
    description: 'Authenticated Council admin only. Read one Campaign by exact id or slug, its Instance and parent binding.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', minLength: 1, maxLength: 128 } }, required: ['id'], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'create_draft_campaign_admin', title: 'Create native draft Campaign (admin)',
    description: 'Authenticated game admin only. Create a DRAFT under an existing Instance through the UI stewardship guard. Repeating the same slug, name, parent and Instance returns the existing draft; incompatible reuse fails closed.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['instanceId', 'name', 'slug'],
      properties: {
        instanceId: { type: 'string', minLength: 1, maxLength: 128 },
        name: { type: 'string', minLength: 1, maxLength: 200 },
        slug: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 128 },
        description: { type: 'string', maxLength: 4000 },
        parentCampaignId: { type: ['string', 'null'], minLength: 1, maxLength: 128 },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'classify_world_instance_admin', title: 'Classify an existing Instance as a world (admin)',
    description: 'Authenticated game admin only. Change only domainType to world with an exact updatedAt version from read_instance_admin; stale or missing Instance fails closed. Idempotent when already world.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['id', 'expectedUpdatedAt'],
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 128 },
        expectedUpdatedAt: { type: 'string', minLength: 1, maxLength: 64 },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
]
