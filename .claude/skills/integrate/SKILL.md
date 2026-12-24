---
name: integrate
description: Braid strands that are drifting from a shared center. Use when Wendell says "integrate", "integrating", or asks to bring two or more pieces of work together. Runs the five basic moves and fills an IntegrateRun.
---

# Integrate

The type is `IntegrateRun` in `backend/app/contracts/practice_moves.py`. It is the checklist: a run is
finished when it validates. Its `SOURCES` are council store records; before running, search the store for a
record that supersedes one and follow the newer text.

1. **Wake Up.** Recover the parent quest, milestone, shared center and at least two existing creations, with
   revisions, purposes and acceptance. Name the drift or the value they are missing together. Include ancestor
   milestones so the work does not go down a rabbit hole.
2. **Open Up.** Name the one relationship that advances the center and every strand. If there is none, say why
   they stay separate and stop there with a Show Up.
3. **Clean Up.** Say what is preserved (identity, provenance, permissions, consent, acceptance), what
   conflicts and what is left out.
4. **Grow Up.** Compose on an authorized surface, keeping the originals. Name a capacity only if someone can
   now do something new.
5. **Show Up.** Exercise the composed thing. Say whether it was composed or enacted, what stays distinct,
   what is unresolved and the next action.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`), success or not. Linking two
records is not integrating them, and nothing closes by being linked.

Check a run: `cd backend && python -c "import json,sys; from app.contracts.practice_moves import IntegrateRun as R; R.model_validate(json.load(open(sys.argv[1])))" run.json`
