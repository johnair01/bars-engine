# Crash Descendant Proof 004
User-relayed Box evidence, 2026-12-03. Harness b7c33e3d28772b44b2f65ea4c98c4be3de013e98.

Observed CHILD_READY 7, CHILD_STARTED 7, host parent and child PIDs 274710 and 274723, ten-second SIGTERM escalation to SIGKILL, removal of bars-db6b793a3a79473cada6bc70a5d9df43, CRASH_DESCENDANT_PROOF_PASS.

The harness verifies service stop, empty launcher cgroup, container absence, empty dedicated runtime and absence of both observed host PIDs. Earlier journal readiness checks were unreliable; container-native logs corrected the observation gap. An interrupted earlier cleanup left a known orphan, subsequently removed.

Scope: transient fixture, not persistent broker or autonomous MCP execution. No claim of universal descendant containment or startup-race coverage. Next gate: persistent broker lifecycle, durable journal recovery and fenced receipt replay. No production activation.
