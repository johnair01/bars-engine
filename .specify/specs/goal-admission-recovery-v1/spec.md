# Feature Specification: Goal admission recovery v1

**Feature Branch**: `agent/chatgpt/seedcraft-admission-spec-v1`  
**Created**: 2026-12-28  
**Status**: Spec signed; clarification and later stages pending  
**Input**: Wendell's no-fit goal pitch, smallest daily altitude, same-ticket Clean Up, and seed-maturity rulings. Carrier: [#1652](https://github.com/johnair01/bars-engine/issues/1652).

## Purpose

A valid intention with no fitting personal LensGoal enters a **held WorkTicket** so the existing five-move engine can resolve its placement. An authorized Show Up admits that *same* ticket against an accepted personal goal or native collective Campaign. Seedcraft under Calrunia is the first exact specimen. The admission receipt is evidence of a resolved work boundary; it is neither a planted gameplay seed nor a Campaign milestone fruit.

## Experience intake

The place is Calrunia's Seedcraft work plot, available through agent chat and later an in-game choice card. In the first minute, a player or agent sees the preserved intention, why the inherited goal failed, the collective Campaign path and an optional daily greenhouse proposal. The player can inspect, accept if authorized, defer or compost; no unseen goal assignment. The card carries the world context when rendered in game, while chat presents the same choices as typed text. Keep the five-move grammar and Seedcraft lineage; the current UI surface and visual references require a separate look pass before implementation.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Keep a collective Seedcraft intention playable (P1)

An agent submits the research-to-seed intention with the author's ruling and source. `career-q1` is unresolved and no personal goal fits. The system explains that refusal, holds one ticket, and returns its root `next_move`. The agent performs Wake Up, Open Up, Clean Up, Grow Up, Show Up in the existing ledger. An authorized actor selects native Campaign `cmy6k64z80z6p9o99y13zfpve` under Instance `cmy6ark0v0xwb9o99g3q5awq1`; Show Up rechecks authority and lifecycle, records one admission receipt, and makes the same ticket ready.

**Independent test**: On a non-production database seeded with the exact native specimen and actor roles, submit the no-fit intent and read the ticket and ledger before and after authenticated release; claim the same ID once. A DRAFT Campaign may hold design work for an authenticated steward. Internal claimable work on that draft is a proposed action-specific permission requiring the existing steward+ role and private visibility; public play and invitations follow the native lifecycle separately. Qualify this policy before release.

**Acceptance scenarios**

1. Given a valid collective-only intent and authorized Campaign context, when no LensGoal fits, then one held ticket retains the source, actor, intent, refusal and Campaign candidate; `next_move` answers Wake Up.
2. Given that ticket, when the legal root moves are logged and authorized Show Up revalidates current Campaign/Instance and actor, then one receipt and one ready transition occur on the same ticket ID.
3. Given a Council campaign record without a native Campaign, or a DRAFT Campaign whose lifecycle forbids release, when Show Up runs, then the ticket remains held and returns a typed reason.

### User Story 2 — Pitch the smallest personal goal when the work is personal (P2)

A creator with no fitting active goal sees a bounded daily **greenhouse seed** with owner, finish, source, evidence for and against nearby goals, and candidate weekly/Campaign plot. They can sow it in the existing daily TTV or held-ticket intake, choose an existing fitting goal, defer, or compost with a reason. Sowing is a nursery receipt, not a new native daily LensGoal, field occupancy, fruit or Campaign credit.

**Independent test**: Compare a genuinely new daily experiment with an action already served by a goal. Only the former gets a greenhouse proposal. A later weekly goal or collective field binding follows its own authority rules; a declined proposal leaves the ticket held.

### User Story 3 — Reconcile daily cultivation into the longer plot (P3)

At weekly reconciliation, the creator reviews daily greenhouse seeds, actions and actual accepted fruit. A viable seed can be transplanted into an existing weekly LensGoal, a proposed week child or an authorized native Campaign field plot/milestone, remain in the nursery, or be composted with reason. Tilling prepares the field (Open Up), hoeing clears a weed (Clean Up), watering tends an existing plant, and harvest requires independently accepted fruit. These acts have distinct receipts; sowing never debits field capacity or claims Campaign credit.

**Independent test**: Reconcile two nursery seeds, one repeated and one abandoned, preserving source lineage, explicit transplant/compost decisions, distinct field capacity and contribution attribution; no automatic Campaign milestone completion or duplicate reward.

### Edge Cases

- Unknown, private or mismatched Instance/Campaign; ambiguous ancestry; wrong actor or missing stewardship; changed lifecycle/version; stale acceptance; conflicting source-key replay.
- Concurrent Show Ups; malformed/unknown admission status; forced ready state; manual unhold, steer, close, auto-recovery or queue claim while pending.
- Historical held tickets and move ledgers without `basis.admission`; directly fitting personal goals; a one-word lexical overlap; an accepted personal goal supplied independently beside a Campaign.
- An inherited `career-q1` remains an explicit refusal. Its text is never silently replaced by a new goal or used to infer Campaign authority.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (intent)**: Validate ruling/source or legal parent source, title, brief, contract, principal and requested context before persisting. A no-fit-but-valid request is keyed to one immutable normalized intent and one source key. Invalid, unauthorized or ambiguous identities fail closed.
- **FR-002 (proposal)**: Return inspect/select/propose/defer choices with fit rationale and owner/steward, altitude, parent, desired result, finish, source and acceptance. Default to the smallest useful daily greenhouse proposal for personal work, using existing TTV/held-ticket intake. Do not persist a `day` LensGoal when native cadence ends at week. Collective-only work may select a native Campaign with no LensGoal.
- **FR-003 (hold)**: Persist one held WorkTicket with a typed versioned `basis.admission`: status, intent digest, actor/principal, original refusal, candidate exact native Campaign/Instance or personal goal, accepted placement reference, version snapshot and created time. A greenhouse proposal or sowing receipt is not a native LensGoal, field plant or ready ticket.
- **FR-004 (moves)**: The existing `next_move` and `log_move` enforce root Wake Up → Open Up → Clean Up → Grow Up → Show Up; no fabricated roll or textual bypass. Clean Up names weed, remedy, affected capacity and verification. No new MCP tool or parallel move graph.
- **FR-005 (authority)**: Resolve native Campaign by exact ID/slug, verify its Instance, actor role and action-specific lifecycle/visibility policy. Existing `src/actions/campaign-crud.ts` gives an authenticated global admin or Instance owner/steward access to DRAFT edit, public read only to LIVE, and invites only to APPROVED/LIVE. Its DRAFT edit guard does **not** authorize WorkTicket release. For internal private work on a DRAFT Campaign, require a separately accepted admission action by the authenticated global admin or owner/steward of the exact Campaign's Instance; re-read that role and Campaign status at release. No public ticket, invitation or gameplay publication follows. Validate an accepted LensGoal by exact ID/stable key and owner, if chosen. A Council research record, lexical suggestion, lane token or agent name alone never grants Campaign authority. Author placement and steward release are distinct decisions.
- **FR-006 (release)**: An authenticated Show Up performs a transactional compare-and-set of held state, admission revision, intent and relevant versions; it appends one admission receipt with before/after identity, authority and actor, and changes that same ticket to ready. Claim inherits the prior ledger. A duplicate identical Show Up reads the same receipt; a conflicting one refuses.
- **FR-007 (guards)**: Claim query, work_begin, unhold, steer, close, recovery and any state-patch path must refuse a pending or malformed admission hold. A client-provided `ready` value cannot release it. No reward, milestone or accepted fruit is minted by admission.
- **FR-008 (compatibility)**: Existing resolved-goal admission keeps its fast path. Historical WorkTickets and move ledgers read without destructive migration; only the new admission version participates in release. Explicit upcast/refusal handles old pilot holds.
- **FR-009 (reconciliation)**: Greenhouse proposals, sowing and accepted action receipts retain source and candidate Campaign linkage without field capacity debit. Weekly reconciliation requires explicit creator/steward transplant into a week LensGoal or authorized native Campaign plot, continued nursery, or compost; actual planting has its own idempotent receipt and capacity check. No duplicate goal, contribution or reward creation.
- **FR-010 (visibility)**: MCP and any game UI show held status, exact blocker, legal next move, proposal alternatives and release receipt without exposing private goal or Campaign material to unauthorized readers.

### Key Entities

| Entity | Authority and identity | Role |
|---|---|---|
| `WorkTicket` | `id`, unique `sourceKey`, `basis`, `state` | One intention and move frame; held until authorized admission. |
| `basis.admission` | Versioned typed envelope; exact principal, intent digest, candidate/accepted placement, refusal, revision | Admission state and replay boundary. |
| `Campaign` + `Instance` | Native IDs, slug and `instanceId`, lifecycle/roles | Collective plot; Seedcraft draft is `cmy6k64z80z6p9o99y13zfpve` in Calrunia. |
| `LensGoal` | Exact id/stable key, `playerId`, cadence, parent, status | Optional weekly or longer personal placement, accepted by its owner; no native day cadence assumed. |
| Greenhouse seed | Existing TTV/held-ticket source, owner, day, finish, candidate plot | Daily nursery experiment; distinct from field planting. |
| Move ledger and admission receipt | Ticket ID, frame/order, actor, revisions, before/after | Independent proof of legal cultivation and release. |

### API contract (before UI)

Use existing `post_ticket`, `next_move`, `log_move` and work claim surfaces. Extend their schemas and return types; do not add a new MCP tool.

- `post_ticket` for a valid no-fit intent returns `{ticket:{id,state:"held"}, admission:{status:"needs_alignment",version,refusal,choices}, nextMove}`. Invalid identities still return typed refusal with no ticket. Do not expose the draft pilot's raw `admissionRecovery` opt-in without the release contract.
- `next_move(ticket,frame:"root")` reads the held ledger and answers the legal step. `log_move` enforces its existing schema and order; its receipt alone cannot change queue state.
- After the legal Show Up ledger receipt, extend the existing `POST /api/work/:id/unhold` path with a typed `admission` continuation `{expectedAdmissionRevision, placement, acceptanceRef, intentDigest}`. The route currently permits a lane token or board-owner sign-in and its ordinary `unholdTicket` has no Campaign-scoped role check; this admission branch must **not** reuse that permission as a substitute. Bind the actor from the verified player session, load the exact Campaign/Instance and owner/steward membership (or global admin) inside the release transaction, and require the explicit action acceptance reference. The branch returns `{ticketId,state:"ready",admissionReceiptId}` or a typed held refusal. The legacy unhold path must refuse `basis.admission` pending tickets. Never accept actor from an untrusted text field or an agent label. This names the implementation path; no such branch exists yet.
- Ticket/readback and claim expose one consistent committed state. No partially ready ticket may be observed.

### State and authority contract

| State | Allowed effect | Refusal/next |
|---|---|---|
| Valid no-fit, no persisted ticket | Save one held intent after identity validation | Root Wake Up |
| Held `needs_alignment` | Legal move receipts and inspectable alternatives; no execution | Next legal move or typed blocker |
| Held, author placement accepted | Validate exact goal/Campaign and actor; Grow Up may bind through existing contracts | Still held until Show Up |
| Show Up transaction passes | Append one admission receipt, same ID becomes ready | Worker may claim |
| Missing, stale, malformed or unauthorized | Preserve hold and history | Typed reason and repairable next step |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The original Seedcraft no-fit specimen yields exactly one held ticket and a native Wake Up; a repeat yields the same ID, never a second ticket.
- **SC-002**: Authorized collective-only Show Up produces exactly one receipt and ready transition on the same ID, with no personal LensGoal; a claim inherits all five root moves.
- **SC-003**: Every refusal in the matrix leaves zero claimable pending tickets and zero admission rewards; concurrent release yields one receipt.
- **SC-004**: Existing fitting-goal admission and legacy ticket reads pass regression unchanged; daily greenhouse sowing and weekly transplant preserve distinct source, field plant and fruit lineage.
- **SC-005**: Independent hosted readback at the deployed revision matches database and test evidence for identity, authority, ledger, state and receipt. A rollback leaves pending holds unclaimable.

## Council contract (council/pipeline.yaml; python3 council/tools/contract_check.py <this folder>)

## The ask

> “When there’s no clear fit, we should be able to pitch one.” “Pitch it at the smallest altitude so a daily goal keeps us Gucci.” “Can we integrate ticket admission and the clean up move?” “This needs to be a spec for all those steps but it needs to wait until the seed has matured.” — Wendell, this thread, 2026-12-27 and 2026-12-28.

**Who it is for:** Players and agents tending work in a personal greenhouse or a collective Campaign plot; stewards who accept placement and release.  
**What they feel now, and what should change:** A valid Seedcraft intention disappears into a personal goal refusal. It should stay inspectable and movable while authority is resolved, then become claimable once.

## Ontology

- `design_intent`: Preserve the intention and make its placement a playable, authorized choice.
- `intrinsic_pleasure`: The seed survives the gate; the player can see what tending unlocks next.
- `ontology_objects`: WorkTicket is held work; daily TTV/held intake is a greenhouse nursery; Campaign/Instance is a collective field plot; LensGoal is optional weekly or longer personal ancestry; admission and transplant receipts are different from accepted fruit.
- `mechanical_claims`: One ticket, one ordered root frame, one transaction and one release receipt.
- `aqal_attention`: Personal agency, shared Campaign stewardship, system authority and visible game experience all remain legible.
- `agency_and_consent`: No inferred personal goal, auto-created Campaign, silent weekly promotion or public release.
- `evidence_and_unknowns`: Native Seedcraft Campaign exists as DRAFT; PR #1656 only holds an unexposed opt-in pilot. Campaign CRUD permits steward+ draft read, public LIVE read, and APPROVED/LIVE invites. Internal draft claim permission and exact authenticated release operation remain to qualify; LensGoal has no documented day cadence.
- `provenance_effects`: Source, actor, chosen placement, revisions and move ledger survive release; admission never claims milestone fruit.
- `risks_and_tests`: Digest omitting actor/Campaign, raw candidate string, malformed hold, forced ready, stale role and concurrent Show Ups; exercise all with database and hosted readback.
- `implementation_translation`: Extend existing WorkTicket basis, goal resolver, native Campaign authority, move ledger and queue guards. Commit Prisma migration if schema changes; otherwise document JSON version/upcast.
- `decision_or_open_authority`: Wendell selected collective-only Seedcraft, same-ticket Clean Up and greenhouse-to-field separation. Proposed internal draft work requires steward+ and private scope; authorized steward must accept that action policy. Public release follows native approval/launch; spec review decides exact continuation surface.

## Reserved items

Campaign publication, consent, release to workers and any reward remain subject to authenticated author/steward authority. This draft makes no live approval, money decision, canonical prose change or attribution to a person beyond the cited author rulings. Unknown authority stays on the Council Board as a held decision.

## Decision provenance and evidence gates

| Decision in this spec | Owner and source | Boundary |
|---|---|---|
| Keep a valid no-fit intention on one held ticket, offer a smallest daily pitch, and use Clean Up in its five-move frame (FR-001–004) | Wendell's rulings quoted in The ask; `goal-no-fit-admission-cleanup-001`; carrier #1652 | Council translation into typed fields and replay semantics is proposed here, not an issued move receipt. |
| Use the native Seedcraft Campaign in Calrunia for collective-only work; do not invent a personal goal (FR-002, FR-005) | Wendell's collective Seedcraft ruling; `seedcraft-admission-open-up-001`; native Campaign `cmy6k64z80z6p9o99y13zfpve` and Instance `cmy6ark0v0xwb9o99g3q5awq1` | The native row is DRAFT. The Council record is lineage, not release authority. |
| Separate daily nursery sowing from field tilling, hoeing, watering, transplant and accepted fruit (FR-009) | Wendell, `daily-greenhouse-weekly-campaign-plots-001`; inherits farm move rulings | Weekly transfer and capacity are future acceptance work; no implied field occupancy or milestone credit. |
| Hold malformed/stale work; release same ticket once and preserve receipts (FR-003, FR-006–008) | Council design synthesis, `seedcraft-admission-clean-up-001`; pilot PR #1656 and issue #1652 supply the failure specimen | Transaction, replay and queue guard are requirements for build/verify, not existing runtime proof. |
| Extend the existing unhold route with a distinct admission continuation and authenticated Campaign role check | Council implementation proposal after reading `src/actions/campaign-crud.ts`, `src/app/api/work/[id]/[move]/route.ts` and `src/lib/campaign/native-campaign.ts` | Current unhold has no Campaign authority; this design does not grant or execute release. |
| Expose choices and receipts without private material (FR-010) | Council experience intake, sealed pass `6FACE_PASS_seedcraft-admission-intake_2026-12-28`; existing Campaign visibility rules | Actual UI, MCP exposure and hosted authorization remain implementation and verification gates. |

| Stage | What its signature attests | Later evidence |
|---|---|---|
| Intake | Proposed encounter brief, player choices and Shaman/Diplomat fields | A playable encounter is checked at verify. |
| Spec | Architect/Regent review of attributed decisions, typed contracts, refusals and acceptance | Code and transaction behavior are checked at build and verify. |
| Build | Implementation at an identified revision and local contract checks | Hosted readback and a player walkthrough are checked at verify. |
| Verify | Falsification matrix, authority and ledger readback, and bounded play walkthrough | Publication and consent remain at ship. |
| Ship | Authorized release with the applicable lifecycle and steward decision | Admission itself never mints accepted fruit. |

**Held authority decision:** Existing steward+ DRAFT read/edit does not by itself prove permission for internal worker claim or public play. FR-005 proposes private steward-scoped draft claim, but this spec does not grant it. The admission branch of the existing unhold route must enforce the action policy above; release only after an authorized steward accepts that placement and the branch rechecks it. If no such authority is established, keep the ticket held with a typed `draft_release_not_authorized` reason. This does not hold the spec review or require a live encounter to sign it.

**Current authority check:** `src/actions/campaign-crud.ts` resolves a signed-in `bars_player_id`, global `admin` role or `InstanceMembership.roleKey` of `owner`/`steward`, and permits DRAFT edit. `src/app/api/work/[id]/[move]/route.ts` gates `unhold` by lane token or board-owner sign-in and calls `unholdTicket`; it has no Campaign role or lifecycle check. The proposed admission continuation above must add those checks before any ticket release, including replay and concurrent release tests. A Council key is sufficient for ordinary Council work, not for this Campaign decision.

## How we will know it failed

- **The cheap test, run before building:** Replay the original `career-q1` refusal against current `post_ticket`; inspect PR #1656's pilot guards and prove that no native release exists. The test must not quietly create a ready ticket.
- **The result that stops the work:** A hold can be claimed or released without actor/Campaign authority, or replay can change intent while retaining the same ID. Keep the release path closed until corrected.

## Signed

- intake: shaman, diplomat (2026-12-28)
- spec: architect, regent (2026-12-28)

Evidence: Council pass `6FACE_PASS_seedcraft-admission-intake_2026-12-28` at check hash `5eb547ad7de761d4f74d537797c3e243a47fb723245a82909a602d956ce3dccd`; the experience intake callsheet passed the canonical intake checker. Its Architect section checks exact identity, state and typed refusal; its Regent section preserves actor, source, DRAFT lifecycle and the distinct steward release. The subsequent authority audit of `src/actions/campaign-crud.ts`, `src/app/api/work/[id]/[move]/route.ts` and `src/lib/campaign/native-campaign.ts` supplies the explicit permission delta in FR-005 and the API contract; the chosen admission branch is a Council design proposal, not existing behavior or a steward's release decision. The decision provenance table and FR-001–010 make those boundaries checkable. These signatures attest the proposed design at their respective stages. Clarify, falsify, plan and analyze remain unsigned; implementation, live encounter and authenticated release require later evidence.
