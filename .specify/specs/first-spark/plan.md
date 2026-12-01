# Plan: First Spark

Slice 1 (small, no storage change): FR-001 and FR-003 guard in the farm route and `farm.plant`; tests from the audit's probes.
Slice 2: FR-002, taken quest BAR into hand or Vault via `addBarToHandForPlayer` (accepts any active owned BAR).
Slice 3: audit schemas, writers, readers, migrations, tests and player data for Garden and Farm; choose the authoritative store; write the reconciliation as its own spec before any migration (FR-004, FR-005).

Local run only: `scripts/local/dev.sh dev`, never production. Reuse record -004's probe sequence as the regression test.
