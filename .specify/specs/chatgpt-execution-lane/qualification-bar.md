# Execution Lane Qualification BAR — ChatGPT lane 001

Inherits council records `chatgpt-lane-foundry-001-execution-checkpoint-001`,
`chatgpt-lane-foundry-001-three-round-contract` and `dispatch-admission-root-cause-001`.
Implements `src/lib/work/chatgpt-lane.ts`; the interface is the Council MCP tools `chatgpt_claim`,
`chatgpt_checkpoint`, `chatgpt_context`, `chatgpt_renew`, `chatgpt_release`, `chatgpt_complete` and
`lane_availability`.

This BAR is passing only when every predicate below is shown by its test, on the exact revision the receipt names.
A transcribed copy of production code is not evidence; a test that imports the production module is.

## Identity and admission

| Predicate | Test |
| --- | --- |
| The allowlisted OAuth principal and client are the only lane authority. | `chatgpt-lane.test.ts` › `takes the lane only for the allowlisted OAuth principal` |
| A council token, a read-only grant, an unknown player or an unknown client is refused, and no ticket moves. | same test, and `refuses a claim from a caller that is not the lane, and writes nothing` |
| A claim names the principal on the ticket and carries a claim id and fence. | `claims the named ticket and attributes it to the principal` |
| A dark lane and a ticket naming an unsupported capability are refused. | `refuses a dark lane and an unsupported capability` |
| A ticket with no lit lane in its order rests held with a reason, never in an exhausted lane. | `queue.test.ts` › `holds a ticket with a reason when every lane in its order is dark, instead of placing it in a dry lane` |
| A hold does not lift, and a failed ticket does not retry, into a dark lane. | `queue.test.ts` › `refuses to unhold into a dark lane, and to retry into one` |
| Existing lanes and their routing are unchanged. | the rest of `queue.test.ts`, `worker-health.test.ts`, `claim`/`move`/`steer` route tests |
| Availability tells an interactive session from an unattended worker. | `reports the interactive lane apart from the unattended ones` |

## Continuity

| Predicate | Test |
| --- | --- |
| Two claims racing for one ticket produce exactly one winner, and a later claim by the same identity resumes it. | `lets exactly one claim hold a ticket and treats a repeat as the same claim` |
| A checkpoint survives the session and is read back by another conversation. | `keeps a checkpoint after the session ends and reads it in another conversation` |
| Renewal extends the lease; a stale fence cannot renew. | `renews the lease and refuses renewal from a stale fence` |
| A lapsed claim is recovered with a new claim id and a new fence; the old claimant cannot mutate or complete it. | `recovers a dormant claim with a new fence and refuses the expired claimant` |
| A private checkpoint is withheld from another principal, though its count is reported. | `withholds a private checkpoint from an authorized successor of another principal` |
| An expired claimant cannot checkpoint or complete. | `recovers a dormant claim…` (first completion) and the checkpoint fence tests |

## Completion

| Predicate | Test |
| --- | --- |
| Evidence without a revision or without an all-zero command set is refused, and the ticket stays claimed. | `refuses evidence that names no revision or no test result`, `refuses completion without valid evidence and leaves the ticket claimed` |
| A valid completion writes a receipt naming the lane, principal, revision, commands and context digest. | `completes with a receipt that names the lane, and a repeat writes nothing` |
| A repeat completion returns the same receipt and writes nothing. | same test |
| Ticket state is `done`, its result carries the receipt, and the lane's availability reads it. | same test; `lane_availability` on the deployment |

## Fixtures

- Identity: `CHATGPT_LANE_PLAYER_ID=test-admin`, `CHATGPT_LANE_CLIENT_SHA256=sha256(<client id>)`, OAuth scope `council`.
- Ticket: `t1`, lane `chatgpt`, state `ready`, attempts `0`, basis `{rows:["q03-1"]}`.
- Dormant ticket: `t1` claimed by `chatgpt:test-admin` with `leaseUntil` one hour in the past, basis carrying claim
  `old-claim` at fence `1`.
- Unsupported ticket: basis `{capabilities:["claim","deploy-production"]}`.
- Dark lane: a `work_lanes` row for `chatgpt` with `dry: true` and no `dryUntil`.
- The tests use an in-memory Prisma stand-in for the queue; `claimTicket` and `moveTicket` are the production functions.

## Execution requirements

- Node 24; `npm ci`, `npx prisma generate`, then `npx vitest run` for the registered suite. `npx tsc --noEmit -p
  tsconfig.json` must pass.
- The lane is qualified only from the exact revision named in the receipt, not from a working tree.
- Deployment: bars-engine holds `CHATGPT_LANE_PLAYER_ID` and `CHATGPT_LANE_CLIENT_SHA256` (the SHA-256 of the
  ChatGPT connector's client id, lowercase hex). Without both, the lane refuses every claim.
- The lane has no `WORK_TOKEN_CHATGPT`; a bearer token is not lane identity.
- `lane_availability` and `chatgpt_context` are read-only tools; a `council:read` grant reaches them and cannot
  claim, checkpoint or complete.

## Receipt schema

`chatgpt_complete` writes this object into `work_tickets.result` and `basis.laneSession.receipt`:

```json
{
  "lane": "chatgpt",
  "ticket": "<work ticket id>",
  "claimId": "<uuid>",
  "fencingToken": 1,
  "principal": "<CHATGPT_LANE_PLAYER_ID>",
  "claimant": "chatgpt:<CHATGPT_LANE_PLAYER_ID>",
  "revision": "<7-40 hex characters>",
  "commands": [{ "command": "npx vitest run src/lib/work/__tests__/chatgpt-lane.test.ts", "exit": 0 }],
  "summary": "<what was done and what it shows>",
  "checkpoints": 2,
  "contextDigest": "<sha256 of the checkpoint array>",
  "completedAt": "<ISO 8601>",
  "url": "<optional https evidence link>"
}
```

## Not qualified by this BAR

- A live ChatGPT conversation claiming under its own OAuth identity. That needs the deployment setting and a real
  session; the BAR carries the acceptance prompt for it (Round 3).
- Cross-conversation continuity on the live deployment. The tests prove the mechanism; a real second conversation is
  required to prove the path.
