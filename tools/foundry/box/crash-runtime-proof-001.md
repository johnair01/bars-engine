# Crash Runtime Proof 001 — user-relayed Box terminal evidence

Branch: `agent/chatgpt/box-execution-gateway-001`.
Proof harness revision: `9b18285591c1e7a75297cc4745960316775d4427`.
Date supplied: 2026-12-03.

## Observations

The user ran the pinned `prove-crash.sh` on Box as root. The terminal reported a transient systemd unit named `box-crash-proof-35f84d4b66c648e38f45c793743d3f47.service`, an active rootless container, and `podman top` showing a host PID for the main Python process. After a forced SIGKILL of the unit main process, a systemd stop and Podman cleanup, the script returned:

```
WARN[0010] StopSignal SIGTERM failed to stop container bars-35f84d4b66c648e38f45c793743d3f47 in 10 seconds, resorting to SIGKILL
bars-35f84d4b66c648e38f45c793743d3f47
CRASH_RUNTIME_PROOF_PASS
```

The user also supplied the earlier process proof `PROCESS_PROOF_PASS` for success, nonzero exit, timeout, cancellation, and isolation, all with `cleanupConfirmed: true`, and an empty final container listing. Its pinned revision was `71626bff9feed420baf1fd8291910fef6f8b42f2`.

## What this establishes

The temporary systemd unit and Podman runtime could be stopped and cleaned in this instance, and the dedicated account's container list was empty at the end. The crash harness checks the service MainPID and cgroup population, verifies that the named container is absent, and checks for zero remaining containers.

## Important limits and follow-ups

- These results are **user-relayed terminal evidence**, not direct autonomous MCP receipt retrieval.
- `podman top` output included only the main Python process; the script does **not** conclusively enumerate and verify the spawned child PID independently.
- The proof exercises a **transient unit**, not yet the persistent broker service; no broker job journal, leased claim, or recovery receipt was verified end to end.
- `recovery_quiescence.confirm_quiescence` currently requires an injected `stop_barrier`; a production-quality barrier must be integrated with lifecycle ownership, and the broker service must not attempt to use its own active service as evidence of having stopped.
- The 10-second graceful stop followed by SIGKILL is a real latency and should be accounted for in recovery budgets.
- Add an isolated crash proof with a marked child PID and an independent process-absence check, plus a fenced receipt/recovery replay proof before enabling production execution.

Status: **Runtime cleanup proof passed; full broker restart recovery and MCP execution remain unverified.**
