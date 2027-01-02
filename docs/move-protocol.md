# Move protocol: how a thread plays the five basic moves through the MCP

Sources (read through the Council Board MCP, 2026-12-18):
- Moves: record `five-basic-moves-creation-recursion-v0-1`, Wendell 2026-12-01: "Wake up to the creation. Open up to the creation clean up blocks to the creation grow up capacity to overcome the block show up by taking aligned action." The aligned step is itself a creation (a child BAR). The loop repeats until action happens. Never force all five in sequence.
- Sequencing: record `move-selection-after-wake-ruling-001` (approved 2026-12-13): after one Wake Up the next move changes something or puts a specimen in front of him; a second Wake in a row names a new fact; one record per move.
- Instruction to play them: Wendell 2026-12-18, "all Claude threads moving forward must use the basic moves and log their results in the council board as well as any BARs they may create or develop while doing the work as well as being able to metabolize vibeulon counts."
- These five are not the 15 Emotional Alchemy moves in `get_bar_cultivation_contract`. EA moves are practices a player does on a felt shift, and that contract mints nothing.

## What each move makes

One list, `src/lib/allyship-deck/move-outputs.ts`. The deck's glossary, `log_move`, `next_move` and this table read it or are
tested against it; Python reads `schemas/moves/move-outputs.json`. Rulings: `basic-moves-outputs-ruling-001` and `-002`,
`farm-move-mapping-ruling-002` and `-003`, `plant-seed-full-cycle-ruling-001`.

| Move | What it does | What it makes | On the farm (PLANT SEED) | `log_move` fields |
| --- | --- | --- | --- | --- |
| Wake Up | Find the seed and do the research. | awareness | A seed is in the inventory. | `cites` |
| Open Up | Receive the charge and till toward the desired experience. | the desired experience | The ground is tilled, in a domain and a campaign. | `unpacking`, `plot`, `options` |
| Clean Up | Clear the weeds and stones. | insight or compost | Weeds and stones are cleared, and a weed may become compost. | `block` |
| Grow Up | Feed compost to a named Game Master face. | a capability | A face is fed, and it gives back a capability. | `feedings` |
| Show Up | Apply the capacity: plant, build, do and show. | an artifact or an action | The seed is planted. | `builds`, `shows`, `reached` |

Wendell, 2026-12-26: *"Grow up isn't a build but a capability"* and *"Show up is where builds happen"*. A move can hold all
five inside it: PLANT SEED ends when its Show Up plants, and WATER is a move of its own (`water-is-its-own-move-ruling-001`).
The deck's stored words (awareness, experience, insight, wisdom, artifact) stay as they are.

## The protocol (paste into server instructions, the worker routine prompt, or a project hook)

Every thread plays the game to do the work. Before and during any ticket:

1. Wake Up. Find context: `read_ticket`, `list_open`, `find_records`, `query_custom_bars` (pass `agent`), `canon_lookup`. Then make the BAR first: `create_custom_bar` with `moveType: "wakeUp"`, `agent: "claude/<thread>"`, `parentId` the BAR it grows from if any. Cite the ids you found. A record is evidence behind the BAR, never in place of it.
2. Open Up. Open the options or the context to the person or the work (the unpacking, alternatives, who it touches). `create_custom_bar` with `moveType: "openUp"`.
3. Clean Up. Name and clear what blocks it (a refused call, a failing check, a stale assumption). `moveType: "cleanUp"`.
4. Grow Up. Feed what Clean Up pulled to a named Game Master face, and name the capability it gives back. No build is asked for. `moveType: "growUp"`.
5. Show Up. Use the capacity: build the fix, the tool or the test, or take the action, and show it (merged or ready PR, live page, answer in chat). `moveType: "showUp"`.

Rules:
- Skip Clean Up or Grow Up only with a reason (`skipped`); never skip Wake Up, Open Up or Show Up. Do not Wake twice in a row without a named new fact. The board enforces these (below).
- A proposed action is not a completed action. Say what you did and what you did not check.
- Each move: one BAR via `create_custom_bar` (with `agent`), then one `log_move` result against the ticket (bars #1471). Same move, ticket and result on the same day is one record.
- Anything "not done" becomes a ticket with a remediation plan (`post_ticket`), and the server checks it: `work_finish`
  and `close_ticket` refuse a close without `leftovers` (`{ticket}`, `{question}`, or `{none: reason}`). Unchecked,
  unmerged and undeployed work counts as left over.
- `post_ticket` takes one of two grounds. His words in chat: `ruling` and `source`. Work you found while on a ticket:
  `from: <that ticket id>`, with `by` and `done`; it keeps that ticket's goal and repo and goes to the claude lane.
  Work for another goal, or a choice that is his, is a board question.
- Every loop answer carries `loop.line`, naming the stage you are in: say it when you report. Lost your key or place,
  call `loop_status`. Advance each stage as you do it; stages written down afterwards are left out of `loop_velocity`.
- Every `work_finish` and `close_ticket` runs `graph_doctor` with `fix: true` and answers what it found. It names
  missing links, unexplained holds and blockers with no ticket, and repairs the ones with one answer. The HTTP and Box close routes are not gated; the
  doctor lists their tickets as closed without leftovers.
- Vibeulons: put the felt shift in `log_move`'s `pendingAward`, or run `award_vibeulon` dry. Only Wendell's own sign-in writes a live vibeulon. A thread never claims one for itself, and does not state a charge he has not reported.
- Questions for Wendell go to the Council Board as a row, never the project chat (CLAUDE.md).
- The six faces steward the graph (`src/lib/board/stewards.ts`). `graph_doctor` answers each face's own list of what is
  torn. A face mends what has one right answer in its own domain without asking, and files a ticket for what has a
  choice in it. There is no meeting and no standing agent.
- The coordinator's chat runs the same loop on his asks.

## A new step goes inside a tool chats already hold

A chat keeps the tool list it read when it connected, so a tool with a new name is out of reach of every chat already open. A new
field on a tool it holds does arrive (tested from such a chat on 2027-01-02, record `weed-chats-act-on-an-old-picture-20270102-001`).

- When a job needs a new step, have the tool people already call answer with that step, the way `put_kit_files` answers an upload slip.
  Add a tool name only for a job that is wholly new.
- When the board refuses or warns, its answer carries what the chat needs to finish. A weed record names which answer should have said it.
- A ticket line that starts `TAKEN` means build nothing for it here.

## Every move names its worker

A move names three parties: the **worker** answers for it, the **lane** carried it, and the **summoner** called him
(record `named-worker-compost-regent-001`).

- Call a worker with `work_begin { ticketId, worker: "Tiller", summoner: "Wendell" }`. One name is one worker. A name used
  before brings that worker back, and the answer's `earlier` hands him his own earlier work to build on. Whoever calls a
  new worker names him. A worker's name is neither a chat's name nor a lane's.
- Log his moves with `agent` set to his name. While he holds the ticket, `log_move` signs the record with `worker`,
  `lane`, `summoner` and `claimId`, read from the live claim. A move logged under another name is not signed as his.
- What a move hands over goes in `work_advance`'s `evidence.made: [{ title, href }]`. It shows on his page,
  `/board/workers/<name>`.
- The claim's lock stays random per chat, so one worker called in two chats holds two claims and shares neither.
- A worker grows in the fifteen development lines (`src/lib/work/lines.ts`; record `tool-shed-lines-grain-ruling-001`).
  His Grow Up names the tool it used, `builds: ["tool:compose_sprite"]`. When a person charges that move or its BAR, he has
  grown in that tool's line. `work_begin` answers his `lines`, and his page shows them. Nothing is refused by line yet.
- A claim with no worker works as before. Old moves are not given a worker afterwards.

## The server enforces the order (NPG-15)

Since NPG-15 the board decides the next move. The rules live in one module, `src/lib/board/move-rules.ts`
(`checkMove`, `nextMove`), and every tool that writes a move uses it:

- **Moves nest in frames** (NPG-15b; records `living-binding-move-as-recursive-creation-wake-001` and
  `living-binding-recursive-turns-wake-001`). A ticket's frames are `root`, any BAR as `bar:<id>`, and `legacy`. A move
  names its `frame` (root when left out); the first move in a new frame names the frame it nests in (`parentFrame`), or
  a BAR frame nests in its parent BAR's frame when that frame is on the ticket. A Show Up that is picked returns its own
  frame. It never closes the ticket, and a child returning never completes its parent: further work after that opens a child
  frame.
- `next_move { ticket, frame? }` (read only) answers what comes next in a frame and what it must carry: `next` is
  `wakeUp`, `openUp`, `cleanUp`, `growUp`, `showUp`, `returned` (open a child frame) or `composted`, `needs` names the
  fields, `call` names the tools that make the move, in order, with the arguments it already knows, and `frames` lists
  every frame with its parent and status. Ask it before a move. A client keeps the tool list it read when it connected,
  so the engine names a tool in its answer when the tool is needed; it does not change the list by stage.
- `log_move` refuses a move out of order, or missing what it must carry, before it writes anything, dry or live. The move
  carries its fields beside `result`: Wake Up `cites` (at least one id it found) and, straight after another Wake Up,
  `newFact`; Open Up `unpacking` with all six questions (`q1` and `q3` with `sources`, `q2` and `q4` feelings each with
  `origin`, `q5` the logic for each of those feelings, `q6` reservations); Clean Up `block`; Grow Up `feedings`; Show Up
  `builds` and `shows`. Open Up, Grow Up and Show Up also carry a receipt (next section). Moving forward past Clean Up or Grow Up needs `skipped: [{ move, reason }]`, or an exemption Wake Up or Open
  Up recorded (`exemptions`). Open Up and Wake Up are never passed over. Going back to an earlier move before Show Up is
  allowed. The order is kept within each frame.
- An agent's `q2` and `q4` are always `origin: "rolled"`, from two rolls of the Emotional Alchemy d20 in `rolls`
  (`[desired, present]`, Wendell on `ou-roll-to-vectors-1`): q2 is the desired roll's destination word, q4 the
  dissatisfied state of the present roll's source channel (`chargesFromRolls`). Its `q5` answers and `q6` carry
  `simulated: true`. `reported` charges are a person's own. A rolled Open Up may carry `proposedVibeulons` for the board
  owner; nothing is minted from a roll.
- `create_custom_bar` takes an optional `ticket`. With `moveType` and `ticket`, a move BAR out of order is refused before
  it is written; its content is checked when `log_move` records it.
- The ledger is a ticket's `log_move` records, oldest first. Records written under these rules (`provenance.rules`) are
  read as written. Records from before the rules are composted, not destroyed: read through an upcaster into the frame
  `legacy` with only the move they hold, never rewritten in the store, never taking a new move and never closing the
  root. The root frame's first Wake Up cites them (`cites` includes `frame:legacy`), so the old work feeds the new.
- A tool is put down in one of three cases (Wendell, 2026-12-26, record `tools-equipped-by-default-ruling-001`).
  `work_release` needs `exit`: `no-energy` (say why in `reason`), `next-move` (the next move is not yours; `waitsOn` names
  what it waits on) or `no-plots` (refused while a ready ticket sits beside your own work). `loop_status` with `by` answers
  `equip`: what you last held and the ticket to pick up. The code is `src/lib/work/equip.ts`.
- Putting a ticket down between moves never counts against it. The three-claim stop holds a ticket after three claims in
  a row that logged no move. A live `log_move` or a closed `work_advance` stage marks the ticket (`basis.moveLogged`,
  `src/lib/work/progress.ts`) and the count starts over from that claim, so a ticket worked one move at a time reaches
  Show Up without a hold (Wendell, 2026-12-30: "we need to fix this whole ticketing issue at the root").
- Publishing to a live page needs `ticket`, an open ticket's id; `<game>/candidate/` is free (`src/lib/live/ticket-lock.ts`).
- The claim's work loop (`work_begin`, `work_advance`, `work_finish`) takes its move order from the same module with the
  `fenced` policy: forward only, and Clean Up or Grow Up is skipped with a validated reason (Wendell, 2026-12-20), never
  past a stage still open.
- The record shapes are published as JSON Schema in `schemas/moves/` (`npx tsx scripts/export-move-schemas.ts`); Python
  tools build their Pydantic models from those files and call `next_move` instead of keeping ordering logic of their own.

## A move leaves a receipt the game can audit

Wendell, 2026-12-26 (records `farm-move-mapping-ruling-002` and `-003`): *"5 options with unpacking is ok that almost
satisfies but doesn't leave reciepts for the game to audit."* and *"Growing up in a certain game master face means providing
the compost that that face takes in and outputs capabilities"*. `log_move` refuses these three without their receipt:

- **Open Up** makes space for the seed. `plot: { domain, campaign }` says where: one of the four allyship domains, and a
  ticket, record, BAR or goal the board holds. `options: [{ option, state, why }]` lists each option as its own entry,
  `offered`, `chosen`, `folded` or `parked`; a chosen one needs `chosenBy`. `answeredBy` says who gave each of the six
  answers: `person`, `record` (the code or the store), `roll` or `agent`. An agent names q1 and q3 and the server fills in the
  rest. An agent that logs a person's answer says where they gave it (`source`). `socratic` and `stillOpen` are optional.
  When no person gave an answer or made the choice, the record is stored `simulated`, and `next_move` says so.
- **Grow Up** feeds a weed to a face. `feedings: [{ face, compost, capability, seen? }]` names the Game Master face, the
  Clean Up record or BAR it was fed, and what can be done now that could not before. A build is not asked for. `seen`, how it
  worked on a case its maker had not used, is what qualifies the capability. The board looks the
  compost up and refuses one from another move. With no weed to feed, pass over Grow Up with a reason.
- **Show Up** names what it made or did (`builds`), shows it (`shows`) and says how far it `reached`: `planted`, `watered`, `ripened` or `picked`. The frame stays open until it is
  picked. Log a further Show Up as it gets further, or go back to a Clean Up when something comes up. The closing read is
  asked once it is ripened.

The four stages are his (`farm-move-mapping-ruling-002`). What each means for a piece of software is the agent's reading, not
ruled: planted is built, watered is tested and shown, ripened is live, and picked is used where it lives with how it landed
known.

Moves logged before `move-outputs/1` keep their words. A Grow Up that lists `builds` reads back with them, and a Show Up from
then is not marked as missing `builds`, because nobody asked it. New records carry `outputs: "move-outputs/1"`, set by the server.

`auditReceipt` and `auditFrame` in `src/lib/board/move-rules.ts` read stored moves back with the same rules, and `next_move`
answers what they find as `audit`. Moves logged before 2026-12-26 are not refused or rewritten: their gaps are listed, and a
Show Up with no stage still returns its frame. The rules can check that a weed exists and a face is named. They cannot check
that the growth was real; `seen` is where that is written.

## Implementation is a Show Up

Implement, or Implementation, is bounded production inside a Show Up (records `rhizomia-implementation-practice-002` and
`implement-show-up-placement-ratchet-001`). It is not a sixth move, a card or a scheduler, and it is never a Grow Up. The recipe
is `.claude/skills/implement/SKILL.md`. The type is `ImplementationRun` in `backend/app/contracts/practice_moves.py`, with its
twin in `src/lib/work/implementation-run.ts`; one set of cases tests both.

- **Where it is checked.** A lane checkpoint (`claude_team_checkpoint`, `chatgpt_checkpoint`, `gemini_checkpoint`) takes the run
  as `practice.implementation`, beside `move: "Show Up"`. `practice_check` runs the same rules dry and says what it could not see.
- **What the server holds it to.** The claimed ticket is its parent and its authority. Its target stays inside the repository
  and files the ticket's contract names. Every round starts where the last one ended, ends at a checkpointed revision, and
  names child moves that `log_move` wrote on this ticket.
- **The budget is spent once.** Rounds, time, compute and cost are bound by the first run and travel with the ticket through
  every later claim. A run that drops earlier rounds, changes the budget or renames the work is refused. Usage is what the
  worker reports; nothing meters it.
- **How it ends.** `ready-for-qualification`, `obstructed`, `scope-changed` or `budget-exhausted`. It returns to its parent
  ticket and accepts nothing. A lane completion is refused while the last run ended any way but ready.
- **Not covered.** `work_begin`, `work_advance` and `work_finish` carry no Implementation run. A worker there can check one with
  `practice_check`, which stores nothing.

## The EA d20 rolls inside log_move

An Open Up's two Emotional Alchemy rolls are made by the server, inside `log_move`, with `roll: true`. There is no separate roll tool (Wendell, 2026-12-21, record `agent-first-ea-d20-native-roll-author-ruling-001`). The code is `src/lib/board/ea-roll.ts`.

- The die is the pinned faces file, `src/lib/board/dice/aligned-action-oracle-001-faces.json`, whose SHA-256 is `KNOWN_DICE.d20`. If the hash does not match, every roll is refused.
- The server draws with `node:crypto.randomInt(0, 20)` and no seed. The first roll is the desired roll: its destination word is q2, a satisfied feeling. The second is the present roll: its source word's dissatisfied state is q4. q3 keeps the conditions and is never rolled.
- Each roll is stored as a receipt record, `ea-roll-<ticket>-<frame>-openup-<1|2>`. It carries die, faceId, dieSha, method, result, actor, move, ticket, frame, time and roller. A transaction-scoped advisory lock gives racing callers one pair of receipts.
- An Open Up that is out of order on its frame rolls nothing. The Open Up record keeps the receipt ids (`provenance.rollReceipts`) and cites both receipts. `create_custom_bar` with `moveType: "openUp"` and `ticket` puts the frame's stored receipt ids on the BAR and links them in the graph, so roll first (a dry call), then make the BAR, then log live.
- A dry call rolls too, so the agent can write q5 for the rolled feelings before the live call. Every later call on the same ticket and frame replays the stored pair. A third roll is refused, and nothing is re-rolled or deleted.
- When a person gives their own answer (`origin: reported`) beside a rolled line, the rolled line is kept and marked `superseded: true`. It needs no q5 logic, and the record's `proposedVibeulons` are dropped. A roll mints nothing; only the board owner awards a vibeulon.
- Agents roll first. Anyone who may log the move can replay stored receipts, so a person can answer over an agent's roll without an unlock. A `superseded` line with no reported answer beside it is refused. A person makes a new draw once unlocked: their player id is in `EA_ROLL_PLAYERS`, a design choice until the game names its own unlock.

## Bounded loop lease and expired claim reconciliation

A work-loop claim carries a bounded 30-minute lease (`LOOP_LEASE_MS`) on its claim, chat session and work ticket. A valid `work_begin({ sessionKey })` before the lease expires renews all three to 30 minutes from that call, so `work_advance` is not the only way to keep a claim alive. A call after the lease lapses is refused with `claim-ended` or `claim-expired` and cannot mutate the claim, session, move, ticket or receipts.

Before a fresh `work_begin` claims a ready ticket, the transaction under the lane lock reconciles only an expired active claim on that ticket. It verifies the claim lease has lapsed, its session lease has lapsed or ended, the ticket is ready and unowned, and the ticket lane and attempt fence match the claim. It marks the old claim, session and open move `expired`, keeps every old move and receipt, adds one `reconcile` receipt, and lets the fresh claim take the next fencing token and open a new Wake Up. A live claim, a session whose lease is still live, or a held, done or re-owned ticket is never displaced. Legacy claim functions and direct database edits are not a recovery path.

The ticket's `attempts` is both its retry count and the loop claim's fencing token, and an authorized recovery resets it to 0: steer and unhold write `basis.recoveries`, and a reviewed retry writes `basis.attempts` with `attemptsBefore`. When the fence no longer matches, the reconcile still proceeds only if one of those records was written after the old claim began and reset a count at or above the old claim's fence. The `reconcile` receipt names that reset under `authorizedReset`. Without such a record the mismatch is refused as `claim-lost`, as before. The old claim gains nothing from the reset: it is marked `expired`, and every loop write is checked against its own claim id, fence, claimant and lease, so the fresh claim's lower token cannot be borrowed by an old session.

## Leave a note for whoever plays this next

You learned something the next worker needs, and the ticket is not yours. Leave it on what is being played, never on a chat:
nobody can tell which chat is which. Wendell, 2027-01-02: "whatever context is playing with those that's were the info needs to be
updated. Downstream on their path".

- Write a record with `post_board_docs`: `kind: "research"`, `title`, `body`, `path: "council/notes/<its id>.md"`,
  `provenance.author`, and `links: [{"to": "<node>", "kind": "asks"}]`. The node is `ticket:<id>`, `bar:<id>`,
  `worker:<name>`, `person:<player id>` or `live:<game>`.
- The board hands it over in `leftForYou`, in the next answer of whoever plays that node or anything downstream of it: a child
  ticket, a BAR grown from it. The holder gets it whole once, then one line in every answer until he answers it.
- He answers it. Wendell, 2027-01-02: "If it's advice then it can't hold the other agent accountable". On any council call under
  his claim: `noteAnswers: [{"id": "<note id>", "say": "did" or "wont", "how": "<what was done, or why not>"}]`. He may
  say no, because the note may be wrong. He may not say nothing.
- Until every note has an answer, `put_live_files` under that ticket is refused, and so is its `done`, through `work_finish`,
  `close_ticket` and `POST /api/work/:id/done`. Only the board owner may close over an open note.
- The answer stays on the note (`read_ticket` shows it to the sender under `answers`) and is added to the ticket's result.
- A note to a worker or a person is settled once. A note on a ticket, BAR or live page is answered once for each ticket played
  downstream of it. It never gets old: it ends when it is answered, or when its record's `status` is `done`.
- What this cannot do: it does not check that a "did" is true, and a put with no ticket named is matched by its page alone.

Code: `src/lib/work/notes.ts`.

## Known holes (tickets)
- Every claude.ai session signs in as `test-admin` with the same client, so a BAR's `creatorId` is `test-admin`. The `agent` argument (this PR) signs the agent's name into the author stamp; `query_custom_bars {agent}` finds it. Per-agent player accounts are a separate ticket.
- `award_vibeulon` live writes only on the board owner's sign-in (by rule, `award.ts`).

## Open Up from an interview (alternative)

The six-question and roll practice remains unchanged. When `next_move.alternatives`
offers `ouroboros` or `chat`, an owner-authorized `log_move` may carry `interview`
instead of unpacking, rolls or awards. The owner's existing chat-ruling attestation
(`artifactShown: true` and `decision: approve`) is required, and only his own sign-in
can save it. Do not submit on behalf of a human or invent an assent. A research record
alone does not authorize a human decision.

**Ouroboros.** Use the exact completed state's private kit path, SHA256, session id,
revision, approval record and body SHA256, the exact goal and affirmative assent. The
receiver hashes the retained bytes and approval, checks the completed state, scope,
revision and explicit approval, and applies the same native frame rules.

**Chat interview.** Set `source: "chat"`. Carry the chat session id, the answers record
id and body SHA256 (`bar-to-seed-open-up-answers-001` for the seed interview), the saved
charge card row id, the reported feelings with their strengths copied from his real
saved answer (`reportedFeelings: [{ feeling, strength }]`), the approved goal record id
and body SHA256 (`bar-to-seed-goal-line-ruling-001`), the exact goal line and his
explicit assent. The receiver hashes both records, reads his saved charge answer, and
refuses if any feeling or strength differs, if the answers record does not cite the
ticket, charge card and goal record, or if the goal record does not include the chat
session, goal, assent and ticket. The move record keeps his reported feelings from his
answer and cites both records and the charge row; it never invents rolls or awards.

A stable session/frame receipt replays without recording a second move; altered
witnesses conflict. This alternative neither rolls nor grants a vibeulon.
The next Clean Up has no inferred elemental pair: qualify its card or BAR
from real evidence. No private transcript is copied into the move record.


### Native Clean Up clearance (root weed repair, pending native witness integration)

A new native Clean Up must not return simply because a block is named. Its `clearance` identifies four distinct receipts: previously blocked action, successful same-actor retry, usable owned compost, and recurrence check. The receiver must independently verify these exact references against authoritative action and inventory state, not copy caller assertions. Partial/failure are practice receipts and leave Clean Up open. Historical move records remain readable, without retroactive clearance. A live write boundary must refuse without verified clearance; a real native receipt producer must be integrated and tested before release. No legacy Between or mock replay counts as actual Homestead play. See Council records weed-growup-off-ledger-workaround-root-witness-001 and surveyor-root-cleanup-practice-gate-001.
