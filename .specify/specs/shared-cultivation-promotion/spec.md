# Shared Cultivation Promotion 001

Source: store record `shared-cultivation-promotion-implementation-001` (spec, plan and tasks embedded), inheriting
`shared-cultivation-promotion-v0-1`, `shared-bar-cultivation-contract-v0-1` and the v0-2 Allyship domains amendment.
Status: draft implementation. No independent Council signoff is claimed; the Six Faces notes below are a synthesis
from the intake only.

## What it is
One deterministic, versioned store (`public/foundry/cultivation/core.js`) with a practice registry (`registry.js`) and a
touch-first card (`ui.js`). First Tree (`public/foundry/first-tree/cultivate.html`) and a bare harness
(`public/foundry/cultivation/index.html`) mount the same core. It sits on the contract in
`src/lib/cultivation/contract/` and the move table; it adds no ledger.

## Requirements and where they stand
- FR1 one reducer and registry, reusing the move table and contract prompts: done, parity tests in `promotion.test.ts`.
- FR2 six questions, Allyship domains in q3, multi-feeling q2/q4, reservations, inherited editable answers, private default, parent/child, no order: done.
- FR3 15 canonical moves; experimental fixtures Activate Hope (metal_wood) and Integrate Gains (fire_earth) from fixtures A and B; Renew Vitality registered and unavailable because no record supplies its move or prompt: done, with that gap.
- FR4 explicit BAR save; simulated mint only for an experimental fixture round with a confirmed shift; stable origin id; replay safe; no wallet: done. Eligibility drift against the real mint path is not audited.
- FR5 First Tree evidence comes from a certified action, ids only; insight alone earns nothing; the old page is unchanged: done.
- FR6 touch-first card, persist and resume, exit callback: done. Cross-surface production proof is not claimed.
- FR7 tests, screenshots: done. MCP discovery/readback: not done (see tasks).

## Six Faces synthesis (intake only)
Shaman: the player's felt truth, mixed states kept. Challenger: replay, stale revision, wrong owner. Regent: canon vs
experimental stays marked; no economy change. Architect: one core, two adapters. Diplomat: consent, private default,
touch targets. Sage: the smallest whole is the core plus one adapter plus a harness.
