---
name: hero-block
description: The Hero Block, one bounded action that helps work just handed to another worker, lane or session. Use when Wendell says "hero block", or right after a real handoff. Runs the five basic moves and fills a HeroBlockRun.
---

# Hero Block

Hero Block sits on top of the five basic moves. It adds no sixth move. The type is `HeroBlockRun` in
`backend/app/contracts/practice_moves.py`; a run is finished when it validates. Its `SOURCES` are council
store records, `hero-block-practice-001` first; before running, search the store for a record that supersedes one
and follow the newer text. Wendell, 2026-12-25: "It's something I want to be able to call regularly and consistently".

**When.** A real handoff of work has just happened, or he calls it by name. On a steer, the board answers the same
offer as `followup` (`src/lib/work/hero-block.ts`); start from it when it is there.

1. **Wake Up.** Recover the handoff and its parent milestone. Say whether the handoff was accepted, offered,
   blocked or returned. Acceptance is recorded only when the recipient gave it.
2. **Open Up.** Name what would make the recipient's work, or its return to the milestone, more fruitful. Choose
   one bounded complementary action: remove a dependency, prepare resources or acceptance fixtures, protect focus,
   preserve context, or ready downstream integration. Check it against the recipient's scope: it leaves their work,
   their acceptance and their direction to them, and it starts no further handoff without authorization. If no
   useful action exists, make deliberate space and record that choice. Unrelated work goes under its own name.
3. **Clean Up.** Before acting, write the benefit someone could observe and what stays the recipient's.
4. **Grow Up.** Name a capacity only if this block grew one. Leave it out otherwise.
5. **Show Up.** Do it within authorized capacity, and deliver it where the recipient can reach it (`delivered_at`).
   A proposal or an undelivered draft counts as nothing delivered. Record support delivered and effect observed as two separate things. The effect is pass, fail,
   unclear or untested, and pass or fail names its evidence. An effect still waiting to be seen is untested with
   `pending_until`. Say when the block is released: integrated, no longer useful, or withdrawn.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`), success or not. A Hero Block asks
for no polling of the recipient and mints or completes nothing by itself.

Check a run: `cd backend && python -c "import json,sys; from app.contracts.practice_moves import HeroBlockRun as R; R.model_validate(json.load(open(sys.argv[1])))" run.json`
