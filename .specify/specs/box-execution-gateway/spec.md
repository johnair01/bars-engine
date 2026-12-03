# Box Execution Gateway (box-execution-gateway)

## What it is

The bounded terminal execution interface external AI clients reach through the canonical MCP server
(`/api/mcp`) and the authenticated REST route (`POST /api/work/execution`). It extends the staged box
execution broker on the Foundry VPS (`.specify/specs/council-gateway` lineage, `bars-execution-broker`
service) — it extends it, it does not replace it.

## Rulers

- External AI clients are not trusted shell users: every submission is bounded by profile, exact commit,
  argv (a runtime and its arguments), cwd, and timeout; validation mirrors the broker's fail-closed
  `execution_contract.py` so a request the server accepts is one the broker would run.
- One queue and one source of truth: the `execution_jobs` table in the existing database. The box broker
  is the only executor; it pulls jobs over `/api/work/execution` with its own drawer token
  (`EXECUTION_BROKER_TOKEN`). No new queue, broker, database or MCP server.
- Fail closed: an unknown action, an unauthenticated caller and an out-of-profile submission are refused
  with the sentence that refused them. The drawer's actions answer 401 without the token.
- Idempotent submission: one idempotency key names one job for good; a late duplicate answers the stored
  job and never executes twice.
- Job ownership: only the submitting principal (or the broker) keeps a claim on a queued job it wants
  gone; status of a terminal job is public to authenticated readers, a queued job's cancel is owner-only.
  Bounded logs: retrieval is incremental by byte offset with a per-call ceiling, never a whole stream.
- Bounded artifacts: the receipt's sealed streams carry the sha256 of the whole stream plus its capped
  prefix; a client verifies hashes it received against material it fetched. No unlimited artifact bodies.

## Proven

- submit → durable queued job; duplicate key → same job, created:false; broker claim → job running under
  lease with attempts raised; heartbeat → lease extended; complete → terminal with a sealed receipt whose
  job id and attempt must match the claim; a lapsed lease returns the job to queued without silent loss;
  cancel on a queued job marks it cancelled with evidence; cancel on a running job sets cancelRequested
  which the broker reads on its next heartbeat and turns into a cancelled receipt; logs answer at most
  LOG_CHUNK_BYTES per call from a bounded stream; capabilities name the profiles, limits and artifact
  permissions the deployment currently grants.

## Slice 1 profiles

- `podman-development`: the broker's existing rootless Podman profile (exact commit from the approved
  list, read-only bind, no network, digest-pinned image).
- `foundry-proof`: the narrowly scoped Foundry proof-execution profile; the broker runs the registered
  procedure for an approved proof job (slice 1: the Broken Road proof runner against its inherited
  manifest) and carries the proof receipt and artifact descriptors back in the job receipt.
