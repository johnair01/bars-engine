# Custodian remediation gates
Status: open; no qualification inferred from authored tests or prior narrative reports.

| Gate | Prerequisite | Required evidence |
|---|---|---|
| R1 | Exact candidate checkout | Recorded commit, source hashes, actual kernel/legacy/broker/runtime regression logs and exit codes |
| R2 | Dependency supply chain | Python 3.12 compatible Pydantic v2 and transitive hash lock, offline wheel installation in reviewed image, import and test receipt |
| R3 | Canonical vocabulary | Retrieve exact Council YAML through authorized read-only resource or verified export; record source hash and mapping; no new semantic canon until reconciled |
| R4 | Runtime | Trusted Node image digest, API/broker capability agreement, isolation and recovery regressions; no unapproved claim left unjournaled |
| R5 | Artifact registry | Content-addressed bounded storage, authenticated provenance separate from digest, authorized staging, immutable bytes, traversal/symlink/race and quota tests |
| R6 | Historical inheritance | Original ST002B4 receipt and adapter bytes registered from authorized host source, hashes verified against Council record, no reconstruction from prose |
| R7 | Cross-language parity | Generated JSON Schema and Python/TypeScript positive/negative fixtures; semantic validators separately tested |
| R8 | Persistent output and activation | Atomic collection, failure evidence, independent qualification and authorization, restart/replay/rollback proof |
| R9 | Deployment | Single reviewed exact revision installation with independent privileged approval; live MCP capability and receipt retrieval proof |
| R10 | Foundry graduation | Actual ST002B5 execution and evidence publication/readback, Node memory sweep against unchanged workload |

R1 and R2 can proceed alongside R3/R4. R5 implementation may proceed against synthetic fixtures while R1–R4 remain open; no activation until required gates pass. R6 uses R5 staging, not broad host mounts. Never equate a valid seal with authentic provenance. No arbitrary host access, paid inference, self-authorization or production gameplay changes.
Every gate receipt must identify exact inputs, command, environment, observed output and disposition. Missing execution evidence means unverified, not passed. Prior conversational test claims without retained execution evidence must be rerun.
