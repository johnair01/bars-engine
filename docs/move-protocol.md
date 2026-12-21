# Move protocol: how a thread plays the five basic moves through the MCP

Sources (read through the Council Board MCP, 2026-12-18):
- Moves: record `five-basic-moves-creation-recursion-v0-1`, Wendell 2026-12-01: "Wake up to the creation. Open up to the creation clean up blocks to the creation grow up capacity to overcome the block show up by taking aligned action." The aligned step is itself a creation (a child BAR). The loop repeats until action happens. Never force all five in sequence.
- Sequencing: record `move-selection-after-wake-ruling-001` (approved 2026-12-13): after one Wake Up the next move changes something or puts a specimen in front of him; a second Wake in a row names a new fact; one record per move.
- Instruction to play them: Wendell 2026-12-18, "all Claude threads moving forward must use the basic moves and log their results in the council board as well as any BARs they may create or develop while doing the work as well as being able to metabolize vibeulon counts."
- These five are not the 15 Emotional Alchemy moves in `get_bar_cultivation_contract`. EA moves are practices a player does on a felt shift, and that contract mints nothing.

## The protocol (paste into server instructions, the worker routine prompt, or a project hook)

Every thread plays the game to do the work. Before and during any ticket:

1. Wake Up. Find context: `read_ticket`, `list_open`, `find_records`, `query_custom_bars` (pass `agent`), `canon_lookup`. Then make the BAR first: `create_custom_bar` with `moveType: "wakeUp"`, `agent: "claude/<thread>"`, `parentId` the BAR it grows from if any. Cite the ids you found. A record is evidence behind the BAR, never in place of it.
2. Open Up. Open the options or the context to the person or the work (the unpacking, alternatives, who it touches). `create_custom_bar` with `moveType: "openUp"`.
3. Clean Up. Name and clear what blocks it (a refused call, a failing check, a stale assumption). `moveType: "cleanUp"`.
4. Grow Up. Build the capacity that overcomes the block (the fix, the tool, the test). `moveType: "growUp"`.
5. Show Up. Take the aligned action and show it (merged or ready PR, live page, answer in chat). `moveType: "showUp"`.

Rules:
- Skip a move only by saying why in the move result. Do not force all five each time. Do not Wake twice in a row without a named new fact.
- A proposed action is not a completed action. Say what you did and what you did not check.
- Each move: one BAR via `create_custom_bar` (with `agent`), then one `log_move` result against the ticket (bars #1471). Same move, ticket and result on the same day is one record.
- Anything "not done" becomes a ticket with a remediation plan (`post_ticket`).
- Vibeulons: put the felt shift in `log_move`'s `pendingAward`, or run `award_vibeulon` dry. Only Wendell's own sign-in writes a live vibeulon. A thread never claims one for itself, and does not state a charge he has not reported.
- Questions for Wendell go to the project chat, not a board row.
- The coordinator's chat runs the same loop on his asks.

## Bounded loop lease and expired claim reconciliation

A work-loop claim carries a bounded 30-minute lease (`LOOP_LEASE_MS`) on its claim, chat session and work ticket. A valid `work_begin({ sessionKey })` before the lease expires renews all three to 30 minutes from that call, so `work_advance` is not the only way to keep a claim alive. A call after the lease lapses is refused with `claim-ended` or `claim-expired` and cannot mutate the claim, session, move, ticket or receipts.

Before a fresh `work_begin` claims a ready ticket, the transaction under the lane lock reconciles only an expired active claim on that ticket. It verifies the claim lease has lapsed, its session lease has lapsed or ended, the ticket is ready and unowned, and the ticket lane and attempt fence match the claim. It marks the old claim, session and open move `expired`, keeps every old move and receipt, adds one `reconcile` receipt, and lets the fresh claim take the next fencing token and open a new Wake Up. A live claim, a session whose lease is still live, or a held, done or re-owned ticket is never displaced. Legacy claim functions and direct database edits are not a recovery path.

The ticket's `attempts` is both its retry count and the loop claim's fencing token, and an authorized recovery resets it to 0: steer and unhold write `basis.recoveries`, and a reviewed retry writes `basis.attempts` with `attemptsBefore`. When the fence no longer matches, the reconcile still proceeds only if one of those records was written after the old claim began and reset a count at or above the old claim's fence. The `reconcile` receipt names that reset under `authorizedReset`. Without such a record the mismatch is refused as `claim-lost`, as before. The old claim gains nothing from the reset: it is marked `expired`, and every loop write is checked against its own claim id, fence, claimant and lease, so the fresh claim's lower token cannot be borrowed by an old session.

## Known holes (tickets)
- `claude_team_*` tools refuse every session: that lane needs `CLAUDE_TEAM_LANE_PLAYER_ID` and `CLAUDE_TEAM_LANE_CLIENT_SHA256` set in the deployment environment. Unattended workers on the `claude` lane never use them and close with `--context none`.
- Every claude.ai session signs in as `test-admin` with the same client, so a BAR's `creatorId` is `test-admin`. The `agent` argument (this PR) signs the agent's name into the author stamp; `query_custom_bars {agent}` finds it. Per-agent player accounts are a separate ticket.
- `award_vibeulon` live writes only on the board owner's sign-in (by rule, `award.ts`).
