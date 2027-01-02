# Spec: Graph-aware Council resolver (read-only next move)

game: no
intake: tooling for the Council's own work, no player sees it. Published from store record `council-graph-aware-orchestration-001` (draft, "proposal, not implemented or independently signed") on 2026-12-01 because no copy was on any branch. Builds on bars-engine #1109 (board graph, ship-next); do not start the build until #1109 has shipped.

## The ask

Wendell wants deterministic MCP next moves and validation, context and resource relationships for newly discovered nodes (per the record). First Hearth is aligned with ownership: players collect resources to make a home of their own in the game.

## Requirements

- **FR-001** A read-only resolver takes a node reference and an intended operation and returns eligible next actions. It writes nothing and creates no new database; it reads #1109's graph, `pipeline_next`, `read_answers`, `list_tickets` and the content store.
- **FR-002** Same snapshot, policy and intent yield the same eligible actions in the same order (blockers and dependencies first, then authorized priority, then a stable tie-break by node id). Independent actions are listed as concurrent with no invented priority.
- **FR-003** Each action carries: move, owning face or field, reason, prerequisites, sources, expected output, validator, lane mode, approval boundary, and the existing ticket id or idempotency key if one exists, so a worker never duplicates a ticket.
- **FR-004** With no eligible action it returns an explicit blocker and why. Hard dependencies are followed cycle-safe and bounded by depth and budget.
- **FR-005** Unknown is not false: an edge with no evidence is returned as `unknown`, never dropped or promoted. Existence, claim validation and authorization are separate fields.
- **FR-006** It never bypasses consent, sign-offs or release gates. A ticket's claim must also check the ticket's `ready` state (claimTicket today checks only that).
- **FR-007** Semantic candidate extraction (LLM) stays outside the resolver; the resolver only routes on recorded edges and statuses.

## Falsifiable tests (Challenger)

1. First Hearth fixture: ownership and approved-hall rulings, the existing ticket, and the missing canonical callsheet. Two fresh clients given the same inputs return the same next action, with no duplicated ticket and no new art prescribed.
2. Cases that must pass: new node, missing dependency, conflicting ruling, stale edge, a cycle, two concurrent requests, a human-approval gate, a manual lane.
3. Fails the spec if a resolver call changes any row, record or ticket, or if two runs on one snapshot differ.

## Not in scope

Event-driven recompute, storage choices beyond what #1109 holds, any write path.
