# Implementation Plan: Goal admission recovery v1

**Branch**: `agent/chatgpt/seedcraft-admission-spec-v1` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)  
**Input**: Matured admission design seed; [issue #1652](https://github.com/johnair01/bars-engine/issues/1652).

## Summary

Extend the existing WorkTicket and move grammar to preserve a valid no-fit intent as a held ticket, then authenticate and atomically release that same ticket after ordered moves and accepted placement. Seedcraft's native Campaign in Calrunia is the first collective-only specimen. This plan defines the implementation investigation and gates; this documentation PR does not ship the release.

## Technical Context

- **Language**: TypeScript, Next.js server, Prisma/PostgreSQL.
- **Current models**: `WorkTicket` has unique `sourceKey`, JSON `basis`, string `state`; `Campaign` has `status`, `instanceId`, slug and membership; `Instance` has ID/slug/domain type; `LensGoal` has ID/stable key/owner/cadence/status.
- **Existing services**: `src/lib/work/chat-ticket.ts` checks a personal LensGoal before `pushTicket`; `alignment-gate.ts` returns options and `checkAncestor` only validates Council campaign records. `queue-admit.ts` and `queue-recover.ts` own queue transitions. The MCP route exposes `post_ticket`, `next_move`, `log_move`. Read exact current files before coding.
- **Draft pilot**: [PR #1656](https://github.com/johnair01/bars-engine/pull/1656) at last inspected head `d11623052f7db32455c7940ab4f449da1eff9a98`. It holds an internal opt-in no-fit ticket and guards ordinary paths, but lacks MCP exposure and authenticated release. Re-check its head before reusing code; do not merge it merely because this spec exists.
- **Storage**: Existing PostgreSQL `work_tickets` and move ledger; prefer versioned JSON `basis.admission` if the atomic receipt and unique replay can be proved there. If a separate receipt uniqueness constraint is necessary, add Prisma schema and a committed migration; no `db push`.
- **Scope**: One ticket admission state machine. Daily greenhouse sowing and weekly field transplant are independently testable later slices, retaining the same source graph and authority. No parallel goal or move engine.

## Design decisions to qualify before code

1. **Principal**: Bind admission actor to authenticated MCP principal/session, not the user-supplied `by` or `postedAs` string. Native CRUD allows steward+ to inspect DRAFT, public read only for LIVE, and invitations only for APPROVED/LIVE. Qualify the proposed policy: steward+ may release private internal work on DRAFT, while public work follows approval and launch. Never infer this permission from content-read alone.
2. **Identity**: Canonicalize the full intent (including source, ruling, brief, contract, principal and native Campaign/Instance) for digest comparison. Keep legacy sourceKey derivation for original intent idempotency; conflicting replay refuses. Do not use the pilot's incomplete digest as release authority.
3. **Continuation**: Select an existing authenticated ticket operation or extend the current MCP action for Show Up revalidation. The operation must enforce ledger order and check current native versions within the transaction. A text move log by itself cannot release.
4. **Atomicity**: Lock/compare the held ticket row; re-resolve goal or Campaign and actor permissions; append one unique admission receipt, update `basis.admission` and `state`, commit together. Replays return the receipt. Test two concurrent Show Ups.
5. **Cadence**: LensGoal documents year/quarter/month/week; daily greenhouse sowing belongs in existing TTV/held-ticket intake. At weekly reconciliation, propose/bind a week LensGoal or exact native Campaign field plot with explicit acceptance. Sowing, tilling, hoeing, watering, transplant and harvest have distinct receipts; only actual field planting consumes capacity.
6. **Historical data**: Distinguish absent admission (legacy fast path), pilot `needs_alignment`, malformed/unknown admission and admitted v1. Define explicit upcast or refusal; never silently drop a hold.
7. **Public surface**: Expose a typed no-fit response, legal move and readback using existing MCP tools only after end-to-end release works. UI can render the same proposal/refusal card; no separate gameplay dashboard architecture.

## Project structure

- `.specify/specs/goal-admission-recovery-v1/`: specification, plan, tasks; add contract/data-model/quickstart after authority investigation.
- `src/lib/work/chat-ticket.ts`, `alignment-gate.ts`: no-fit classification and typed proposal/hold.
- `src/lib/work/queue-admit.ts`, `queue-recover.ts`, claim query: complete hold guard and atomic release.
- Existing move ledger and `src/lib/mcp/` handler/schema: legal continuation and readback.
- `prisma/schema.prisma`, `prisma/migrations/`: only if a new durable constraint/field is required.
- Relevant `*.test.ts` suites plus PostgreSQL transaction regression and hosted MCP readback.

## Proof order

1. Reproduce the no-fit refusal and inspect live native Campaign/Instance and role/lifecycle rules. Record exact source versions. Confirm a DRAFT specimen is sufficient for a held ticket and determine release eligibility.
2. Qualify a typed contract and state transition with the actual move ledger. Ensure `next_move` on held root returns Wake Up and its Show Up continuation cannot skip or spoof receipts.
3. Reuse/rework PR #1656's bounded hold behind tests. Add actor/Campaign binding, complete guard coverage, replay checks and explicit legacy behavior.
4. Implement authenticated release and receipt in one transaction. Exercise stale and concurrent cases using local PostgreSQL; hand off to an environment with PostgreSQL if this workspace cannot run the gate.
5. Expose the feature through existing MCP schema after release is qualified. Confirm hosted readback at the deployed exact revision. Create a minimal in-game choice surface only when the API contract passes.
6. Verify daily greenhouse sowing and weekly transplant slices separately. They cannot satisfy collective-only Seedcraft admission by themselves.

## Verification and deployment

- Targeted deterministic unit tests for fit, proposal, identity and move order; PostgreSQL integration tests for transaction, source-key conflict, stale versions, row lock, double Show Up and guards.
- Run `scripts/local/check.sh --build` with workspace-local PostgreSQL, plus repository CI. A passing mocked suite is insufficient for transaction proof.
- Hosted MCP readback: original intent → held ticket → five native move receipts → authorized Show Up → same ID ready → claim; refusal matrix leaves holds unclaimable. Independently inspect database receipt and Campaign/Instance versions.
- Rollout default deny: migrate/upcast safely, enable the typed MCP path only after the release gate. Rollback disables new admission/release and keeps pending tickets held; verify no worker can claim one.
- No seed planted, CampaignMilestone achieved, contribution accepted or vibeulon issued from an admission receipt.

## Dependencies and separate weeds

- Native Seedcraft Campaign `cmy6k64z80z6p9o99y13zfpve`, Calrunia Instance `cmy6ark0v0xwb9o99g3q5awq1`; role/status qualification remains.
- PR #1648 carries Instance world typing and MCP parity; its draft is not a prerequisite to creating the existing native Campaign.
- The Seedcraft frontier is `complete:false` due to superseded `seedcraft-native-binding-milestone-001` still projecting an invalid dependency. Repair its active-record projection separately; admission success does not itself make the graph complete.
- Council records: `seedcraft-goal-admission-refusal-001`, `seedcraft-blocker-remediation-internal-wakeup-001`, `seedcraft-admission-open-up-001`, `seedcraft-admission-clean-up-001`, `admission-release-spec-maturity-gate-001`.

## Council contract (plan)

primitives: existing WorkTicket, native Campaign/Instance, LensGoal, move ledger and Council alignment; no parallel graph  
footing: exact Calrunia/Seedcraft refusal, native DRAFT Campaign and draft PR #1656; Council records above  
tier: Counselled; design can enter review, release authority remains unqualified  
scout: read existing goal resolver, Campaign role/lifecycle, ticket transitions and MCP schema before code  
skills: design-ontology, intake_check, better, brief-master, six-faces, primitives, scout  
skipped: art-direction - this documentation pass has no visual asset; game UI look pass remains before build

## Constitution check

| Article | Verdict | Why |
|---|---|---|
| 1 Questions go to the board | pass | Open authority stays explicit in Council source records. |
| 2 The player comes first | pass | Preserve intent and choice without hidden goal assignment. |
| 3 Primitives and footing | pass | Reuse native objects and exact specimens. |
| 4 Ontology invariants | pass | Admission receipt is distinct from seed/fruit/milestone. |
| 5 Cheapest proof first | pass | Reproduce refusal and test hold/authority before release. |
| 6 Tool before build | pass | Extend existing MCP tools and queue. |
| 7 Something to see | pass | Tasks name the hosted readback and one-click game proof before feature verification. |
| 8 Reserved items | pass | Publication and consent stay with authenticated author/steward; spec has Reserved items section. |
| 9 One session, one piece | pass | One ticket; bounded slices for daily/weekly. |
| 10 Transcend and include | pass | Preserve legacy goals, tickets and move histories. |
