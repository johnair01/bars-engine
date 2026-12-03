# Orchestration Inheritance 001
User direction: architectural inspiration, not vendor evaluation or installation. Continue existing gateway and assignment work; no new subscriptions or external platform proofs.
## Six Faces synthesis
- Shaman: Nomad desired state vs allocation vs evaluation; pending placement is legitimate. https://developer.hashicorp.com/nomad/docs/concepts/scheduling/how-scheduling-works
- Challenger: Buildkite outbound polling, bounded execution, artifacts and cache affinity; incremental Git mirrors. https://buildkite.com/docs/agent/reference-architectures
- Regent: BullMQ atomic transitions, idempotence and bounded retries; retain execution quarantine until cleanup proven. https://docs.bullmq.io/patterns/idempotent-jobs
- Architect: Temporal durable event history, explicit dependencies, distinguish negative result from infrastructure failure. Adopt small transition history, not full replay engine. https://docs.temporal.io/durable-execution
- Diplomat: OpenHands typed tools, workspace and model separation; common worker capability manifest. https://github.com/OpenHands/docs/blob/main/sdk/arch/overview.mdx
- Sage: Dagster persistent assets with producer and upstream dependencies; reuse existing Foundry receipts/registry. https://dbt-tags.dagster.dagster-docs.io/concepts
## Implementation priority
P0: finish gateway boundary and authenticated execution gates independently; preserve passing baseline. Assignment branch: nullable assignment candidate, explicit access domain, hard eligibility before soft preference, atomic assign/unassign, reason for pending, no automatic bounce after explicit unassignment. Audit consumers before schema migration.
P1: incremental Git fetch and cache affinity; typed failure classes and worker manifests using existing lane metadata where possible.
P2: durable campaign dependency and transition records, artifact lineage and invalidation, measured scheduling feedback.
No external-system tests required for inspiration; our own implementation still requires regression and security proofs. Qualitative maturity estimates are not comparative benchmarks. No production migration or activation authorized.