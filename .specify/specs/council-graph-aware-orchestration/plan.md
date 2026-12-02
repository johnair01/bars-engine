# Plan: Graph-aware Council resolver

0. Wait: #1109 shipped. Then audit its actual graph tables and tools; the record says no general traversal tool exists today.
1. Pure function `resolveNext(snapshot, policy, intent)` with fixtures; no I/O. Policy lives in a versioned rules file.
2. Thin read-only MCP tool wrapping it, filtered by the existing read scope (`council:read`).
3. Claim-time check that the ticket is `ready` (FR-006).
4. Fixtures: First Hearth plus the eight cases in the spec. Compare two fresh clients.

Reuse before building: `pipeline_status`, `pipeline_next`, `ontology_profile`, `faces_lens`, `read_answers`, `list_open`, bars-engine #1109 and #1112 (`bar_trace`).
