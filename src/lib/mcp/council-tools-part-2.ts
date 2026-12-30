import { MOVES } from '@/lib/board/move-log'
import { LOOK_TOOLS } from '@/lib/board/look-app/look'
import { SPRITE_TOOLS } from '@/lib/wa/sprite-tools'
import { FOUNDRY_TOOLS } from '@/lib/mcp/foundry-tools'
import { FOUNDRY_FILE_TOOLS } from '@/lib/mcp/foundry-file-tools'
import { ASSET_FOUNDRY_TOOLS } from '@/lib/mcp/asset-foundry-tools'
import { LEDGER_MCP_TOOLS } from '@/lib/mcp/ledger-tools'
import { LOOP_READ_TOOLS, LOOP_TOOLS } from '@/lib/mcp/loop-tools'
import { CUSTOM_BAR_MCP_TOOLS } from '@/lib/mcp/custom-bars'
import { BAR_QUERY_TOOLS } from '@/lib/mcp/bar-query'

const MAX_LIVE_FILES = 50
const STRAND = {
  type: 'string',
  description: "The strand's name, as council/loops/<strand>.json carries it, e.g. `hand-grip`.",
}

/** The typed practice invocation (src/lib/work/practice-gate.ts), named in one line: the tool list has a size budget and the gate's parser checks the shape. */
const PRACTICE_SCHEMA = { type: 'object', description: 'Optional: {move, mode: observation|execution, recovered?, receipt?, blocker?, implementation?}. implementation, Show Up only: an ImplementationRun.' }

export const TOOLS_PART_2 = [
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
    description: 'oracle-route-01: a stuck signal, a three-coin cast and its Retrospective-Three-Coin toss give one hexagram BAR and `nextAtomId`. `input`: targetGoalId, frontier, openDecisionIds, activeStuckSignal, deltaNote. `cast`: {hexagramId, seed?, changingLines?, relatingHexagramId?}. `rtcm`: {seed, coins, heads, verdict, confirmed}; under 2 heads it routes nothing. Writes nothing.',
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
    description: 'Find linking faults: a close with no leftovers, a hold with no linked blocker, a ready ticket still blocked, a blocker with no ticket, ready work with no goal, an open card that reaches no work, and a card asking about finished work. `stewards` lists each face\'s own. `fix: true` stores missing links and tickets. `days` of done work read (default 7).',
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
    description: 'Log a basic move against its ticket. Dry by default; same move, ticket and result on one day is one record. '
      + 'Only the owner awards a felt vibeulon. A live log returns closingRead; call show_look with its id.',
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
    description: 'A book in Admin Books named by exact id or slug: its edition (source-file SHA-256, page count, text SHA-256), whether that still holds, its table of contents and sections, and how to read it with book_read. Never returns the text. Pass expect_source_sha256 to check the edition. Read only.',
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
    description: 'One window of a book\'s stored text (Admin Books), at most 40,000 characters, named by the edition hash book_manifest gives. Read from offset 0 and pass back next.offset until next is null; or read pages {from, to}. Each answer gives its range and the chunk\'s SHA-256. A read of a changed edition is refused. Read only.',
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
    description: 'Take the oldest ready ticket in the chatgpt lane, or the ticket named by ticketId, as this authenticated ChatGPT identity. Returns the claimId and fencingToken every later move must present. A second claim returns its live claim. Refuses a council token, an unknown client, a dark lane and a claimed ticket.',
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
    description: 'One call before you work a ticket or a topic: the ticket with its parent quest, basic move, bounce history, his rulings on its rows, the graph around it, its goal\'s frontier, records and looks naming the topic, and canon blocks named in `canon`. With a ticketId it writes a context receipt and returns its id; cite it when you close the ticket. A hole is a ticket (post_ticket), not something to improvise around.',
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
    description: 'Finish the claimed ticket. Evidence names a revision, a summary and either commands with their exit status (all zero) or an https link. A concept-art ticket takes a summary and evidence.pictures (put_picture ids), no revision; its pictures pass to the waiting build ticket.',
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
]
