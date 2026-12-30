import { MAX_CONTENT_FILES } from '@/lib/board/put-content'
import { TOOLS_PART_2 } from '@/lib/mcp/council-tools-part-2'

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

export const TOOLS_PART_1 = [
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
    description: 'Send a ready or held ticket to `lane`, or pass `hold`, `breakdown` (a campaign of five move quests), `unbounce`, or `split` (a concept ticket in the image lane). A ticket that needs an image model is refused by other lanes; so are a claimed ticket and a lane whose lamp is out.',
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
    description: 'Write one ready work ticket. Give `ruling`, his words from a chat or thread, or `from`, the ticket whose work turned it up. Choose the goal the work best serves, or propose one with `newGoal`, and tell him which and why. A repeat is refused. Without repo, files and done it stays out of the Freebuff and DeepAI lanes.',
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
        goal: { type: 'string', description: 'The open goal it best serves, by LensGoal id. A call without one lists them.' },
        newGoal: { type: 'object', description: 'When no open goal fits: propose one. It waits as a draft until he keeps it.', properties: { title: { type: 'string', description: 'The outcome, one sentence.' }, why: { type: 'string', description: 'Why no open goal fits.' }, under: { type: 'string', description: 'The active goal it sits under.' }, domain: { type: 'string', description: 'Without under: relationships, career, money, health or allyship.' } }, required: ['title', 'why'] },
        needs: { type: 'array', items: { type: 'string' }, description: 'What a lane must hold to start it. `["image"]` means the work is a drawing: it goes to the image lane (chatgpt) whatever `lanes` says, and Claude lanes cannot claim it. Left out, a title naming concept art, key art, a character sheet or style frames counts the same; `[]` says not.' },
        build: { type: 'string', description: 'With concept art: the Claude build that follows, as a `then` line. The ticket becomes two: the concept ticket (image lane) and the build, held until the concept finishes with pictures.' },
        gate: { type: 'string', description: 'With build: `look` (default) holds the build for his approval of the pictures (unhold lifts it); `auto` readies it the moment the pictures exist.' },
      },
      required: ['title', 'brief'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
]

export const TOOLS = [...TOOLS_PART_1, ...TOOLS_PART_2]
