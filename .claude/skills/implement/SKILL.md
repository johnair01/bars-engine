---
name: implement
description: Implement, bounded production rounds inside a Show Up. Use when Wendell says "implement", when the aligned action is a creation that will take more than one round, or when Qualifying returns a residual to fix. Fills an ImplementationRun.
---

# Implement

Implement sits inside a Show Up. It is not a sixth move, and it is never a Grow Up: Grow Up makes a capability, and builds
happen in Show Up (`docs/move-protocol.md`, "What each move makes"). The type is `ImplementationRun` in
`backend/app/contracts/practice_moves.py`. Its `SOURCES` are council store records; before running, search the store for a
record that supersedes one and follow the newer text.

**When.** One of three triggers: the aligned action is a creation with work left in it (`creation-aligned-action`), he asked
for it (`implementation-request`), or Qualifying returned something concrete (`qualification-residual`, with its receipt).

**Before the first round, bind it.** The parent ticket and milestone. The creation and its acceptance. The target: the
repository and the files, inside the ticket's contract. The authority, which is the claimed ticket. The checkpoint the work
starts from, and the capacities you already hold. The budget: rounds, seconds, compute and cost. With no budget, stop and
ask for one through the ticket.

**Each round.**

1. Recover where the artifact is now, and what acceptance still lacks.
2. Choose the child basic moves that gap needs. All five are not required, and a Show Up is.
3. Play them. Log each with `log_move` in a child frame, so each has a receipt.
4. Keep the revision before and after, the files touched and what was used.
5. Compare the artifact with its acceptance. Go again while budget and gap both remain.

A message, a plan or a next step found is not a round. The artifact changed, or there was no round.

**Checkpoint it.** Send the run with `claude_team_checkpoint`, `chatgpt_checkpoint` or `gemini_checkpoint` as
`practice: { move: "Show Up", mode: "execution", receipt, implementation }`, with the round's `revision`. The first run is
stored as `checkpoint:<n>`. The next one names it in `previous_run_receipt`, carries every earlier round in `prior_rounds` and
keeps the same budget. A new claim on the ticket inherits both. `practice_check` runs the rules dry.
In a lane worked through `work_begin`, only the dry check is there.

**End it.** Name one exit, with its evidence:

- `ready-for-qualification`: the last Show Up succeeded. The run goes back to its parent, and Qualifying is a separate act.
- `obstructed`: something outside this work stops it. Say what, and do not probe the same blocker twice.
- `scope-changed`: the target or the authority no longer covers the work.
- `budget-exhausted`: a cap is reached, or the next round would pass one. A larger budget is a new authorization.

A run accepts nothing, closes no ticket and mints nothing.

Check a run: `cd backend && python -c "import json,sys; from app.contracts.practice_moves import ImplementationRun as R; R.model_validate(json.load(open(sys.argv[1])))" run.json`
