# Box Execution Gateway 001 — draft
## Requirements
Reuse canonical MCP, queue and evidence store. Dedicated execution lane with no fallback into ordinary workers. Explicit per-requester execution grant; separate broker credential. Registered operations require local exact revision approval. Development requests use trusted repository, exact SHA, argv, relative cwd, bounded CPU/memory/disk/output/time and no external network by default. No shell interpolation. Sandbox must deny host files, secrets, privileged sockets and root; fail closed if isolation unavailable.
Durable job ID, requester-scoped idempotency with payload conflict rejection, fenced claim attempts, heartbeat, cancellation, incremental separate streams, explicit truncation, actual exit status, artifact hashes and canonical receipt. Never retry a potentially running job without fencing and confirmed termination.
## Acceptance
Run exact 36917aa4d8d9f77dcda69edc958eaf53dfe26383 regression suite and isolated staging installer; verify actual test count, refusal cases, clean checkout, no activation, no production writes, zero inference. Test timeout, process-tree cancellation, unauthorized access, filesystem/network escape, secrets, quotas, duplicate submissions, restart, artifact integrity and independent receipt readback. Preserve routing-001.
## Status
Draft; no Council signatures or runtime verification yet.
