# Tasks: Goal admission recovery v1

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), issue [#1652](https://github.com/johnair01/bars-engine/issues/1652) and the exact Seedcraft Council records.  
**Status**: Proposed, unimplemented. Check the current PR #1656 head before adopting its pilot. The documentation branch does not release work.

## Phase 1 — Qualify the existing contract

- [ ] **T001** Reproduce the original `career-q1` no-fit response against `post_ticket` on local test data; preserve refusal and zero-write evidence. Read native Seedcraft Campaign, Calrunia Instance, role membership and lifecycle policy at exact versions.
- [ ] **T002** Inspect `chat-ticket.ts`, `alignment-gate.ts`, queue claim/recovery, move ledger, MCP schema and `prisma/schema.prisma`. Name the existing authenticated continuation surface for Show Up and any path able to set `ready`.
- [ ] **T003** Resolve whether DRAFT Campaign permits a held design ticket and which lifecycle state/role permits claimable work. Record the author placement and steward publication boundaries separately. Refuse release while this is unknown.
- [ ] **T004** Define versioned `AdmissionV1`, normalized full-intent digest, principal binding, typed refusal and receipt contract in this feature's `contracts/` and `data-model.md`. Specify absent/pilot/malformed upcast and source-key conflict semantics.

## Phase 2 — Held ticket and legal moves (P1)

- [ ] **T005** Add failing tests for one valid no-fit collective intention → one held WorkTicket → root `next_move` Wake Up, repeat same ID, conflicting actor/Campaign/brief refusal.
- [ ] **T006** Adapt PR #1656's hold path to validated exact native Campaign/Instance identity and authenticated principal. Preserve existing resolved-goal fast path and the original source/ruling/intent; do not publish the raw pilot opt-in as the final API.
- [ ] **T007** Add failing tests for held `work_begin`/claim, unhold, steer, close, auto-recovery, state patch and malformed status. Enforce defense in depth at the SQL claim predicate and every mutation path.
- [ ] **T008** Verify the existing move engine enforces Wake Up → Open Up → Clean Up → Grow Up → Show Up on the held root ticket. Clean Up receipt must carry weed, remedy, capacity and verification. No textual move log lifts the hold.

## Phase 3 — Authenticated same-ticket release (P1)

- [ ] **T009** Add PostgreSQL transaction tests: exact actor and accepted placement, wrong Instance, wrong/stale role, disallowed DRAFT action, old versions, conflicting replay and two concurrent Show Ups. Assert one receipt and one ready transition or unchanged hold.
- [ ] **T010** Implement Show Up continuation through the qualified existing operation, with transaction/row compare-and-set, current native Campaign or LensGoal checks, admission revision and intent digest, unique receipt and same WorkTicket ID. Commit migration with schema if a durable uniqueness constraint is added.
- [ ] **T011** Read back ticket, native authority, ordered move receipts and admission receipt. Claim once; assert inherited ledger and zero minted reward, contribution, milestone fruit or planted gameplay seed.
- [ ] **T012** Extend the existing MCP schema/result for the typed no-fit choice and release only after T009–T011 pass. Verify unauthorized readers do not see private alternatives.

## Phase 4 — Daily and weekly slices (P2/P3)

- [ ] **T013** Qualify daily cadence against current LensGoal and daily task contracts; choose the smallest legal personal goal proposal form. Test direct fit versus genuinely new daily work and declined/deferred proposals.
- [ ] **T014** Implement accepted personal placement through existing owner validation. Keep the collective Campaign link independent; never create a fictitious LensGoal for collective-only work.
- [ ] **T015** Add weekly reconciliation of actual daily actions and fruit: fold into an existing goal, propose a weekly or collective milestone for acceptance, or compost with reason. Test provenance and duplicate attribution/reward refusals.

## Phase 5 — Verification and rollout

- [ ] **T016** Run targeted tests, TypeScript check and `scripts/local/check.sh --build` against workspace-local PostgreSQL. If local Postgres is absent, hand the exact revision and regression command to an authorized environment with it; record actual result, not a mock substitute.
- [ ] **T017** Qualify CI and production-safe rollout/rollback. Hosted MCP readback at exact deployed revision repeats the original Seedcraft specimen through held, five moves, same-ticket release and claim. Verify all refusal rows and idempotent replay.
- [ ] **T018** Only after readback, consider the native collective-only binding gate complete. Associate any accepted CampaignMilestone fruit through its independent contribution contract. Repair the superseded-record frontier projection on its separate carrier before trusting `complete:true`.

## Acceptance ledger

| Gate | Evidence required | Current |
|---|---|---|
| Design maturity | Internal Wake Up, Open Up, Clean Up, author placement, refusal/readback matrix | Council records saved; spec draft |
| Hold | Native held ID and next_move Wake Up with exact actor/Campaign | Not qualified |
| Release | One authenticated same-ID receipt, ready state and claim inheritance | Not implemented |
| Public/production | Lifecycle/role acceptance, PostgreSQL regression, CI and hosted readback | Held |
| Campaign fruit | Independent milestone contribution acceptance | None |

## Dependencies

T001–T004 precede hold/release code. T005–T008 precede T009–T012. T013–T015 are separate slices and do not block collective-only Seedcraft admission. T016–T018 follow the relevant implementation. Each phase is reviewable without claiming an unperformed native move.

proof: Hosted Council ticket readback at the exact Seedcraft held and admitted states, with a one-click game preview when the choice card exists.
