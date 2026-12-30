---
name: upstream-adjustment
description: The upstream graph steward adjustment. Use when Wendell says "upstream adjustment" or "graph steward adjustment", at the end of a session, and after a correction. Lists where the board, graph or a rule misled, ranks them, and fixes or tickets the top one at its source. Runs the five basic moves and fills an UpstreamAdjustmentRun.
---

# Upstream adjustment

The upstream adjustment sits on top of the five basic moves. It adds no sixth move. The type is
`UpstreamAdjustmentRun` in `backend/app/contracts/practice_moves.py`; a run is finished when it validates. Its
`SOURCES` are council store records; before running, search the store for a record that supersedes one and follow
the newer text. Wendell, 2026-12-25: "It's something I want to be able to call regularly and consistently".

1. **Wake Up.** Go back over the session. List each place the board, the graph or a rule gave a wrong signal, or
   made a worker do by hand what the graph could hold. Read his corrections, tool refusals, hand checks that
   contradicted the board, duplicate work and moves logged out of order. Each item names the wrong signal, the
   evidence and who it misleads.
2. **Open Up.** Rank the items by how many sessions each one misleads and what it costs, with a reason for each
   place. The first is the pick.
3. **Clean Up.** Before proposing anything, search the board, the open pull requests and the tickets for each item
   (CLAUDE.md, "Fail-Fix Workflow"). Mark each as already ticketed with the id, already fixed with the fix, or new
   with the words searched.
4. **Grow Up.** Name a capacity only if someone can now catch a signal they could not. Leave it out otherwise.
5. **Show Up.** Fix the pick at its source: the rule module, the tool, the skill or the contract. When the fix is
   larger than the session, post a ticket for it (`post_ticket`). Every other new item gets its own fix or ticket
   in the same call; none is left for a later call. A workaround is written down where the next worker will find
   it, or it is removed. Then give the ranked list. Each item carries the wrong signal, who it misleads, the fix at source and its
   state: fixed here with the pull request or record, ticketed here with the id, or already fixed or ticketed. If
   every item was already ticketed or fixed, say so in `nothing_new`.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`), success or not.

Check a run: `cd backend && python -c "import json,sys; from app.contracts.practice_moves import UpstreamAdjustmentRun as R; R.model_validate(json.load(open(sys.argv[1])))" run.json`
