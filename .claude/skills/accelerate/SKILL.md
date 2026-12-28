---
name: accelerate
description: The Accelerate meta-move, run over the five basic moves. Use when Wendell says "accelerate" or asks to get somewhere faster. Fills an AccelerateRun.
---

# Accelerate

Accelerate sits on top of the five basic moves. It is not a sixth move. Builds belong to Show Up (`docs/move-protocol.md`). The type is `AccelerateRun` in
`backend/app/contracts/practice_moves.py`; a run is finished when it validates. Its `SOURCES` are council
store records; before running, search the store for a record that supersedes one and follow the newer text.

1. **Wake Up.** Recover the parent milestone, the milestones above it, the actual constraint, current evidence
   and whoever already holds it.
2. **Open Up.** Choose one move on an existing ticket. Aim at more than one milestone's acceptance when that
   is honest. If someone is already working the constraint, hold and say when to resume.
3. **Clean Up.** Before building, write the acceptance, a specimen, a qualified instrument, where the receipt
   returns and the resource ceiling. A missing shared instrument is fixed first, once.
4. **Grow Up.** Name the capacity the constraint asks for and feed it. Nothing is built here. Leave it out when no capacity
   grew.
5. **Show Up.** Build the smallest complete slice and name it (`made`). Repair a recurring failure in the shared place. When it
   takes more than one round, run Implement (`.claude/skills/implement/`). Log success, partial or failure. Claim no speedup without a matched baseline. Record the next
   move, or why there is none.

**When a run finds no speedup.** Before reporting it, hold a six-face pass (`.claude/skills/six-faces/`) on how to
speed up by working in parallel or by putting more agents on the work, and report the pass with the run. Wendell,
2026-12-24: "If it finds you can't speed up then it needs to do a 6 game master analysis for how to speed up by
working in parallel or leveraging more agents on the work". First pass held under this rule:
council store record `one-hand-hold-parallel-six-face-pass-002`.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`). Do not repeat an unchanged
blocker, dispatch, mint or spend on the strength of this skill.

Check a run: `cd backend && python -c "import json,sys; from app.contracts.practice_moves import AccelerateRun as R; R.model_validate(json.load(open(sys.argv[1])))" run.json`
