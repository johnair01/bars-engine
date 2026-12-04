# Cross-surface parity — Elder quest proof

Owner direction: all BARS features should be available in both 2D and 3D, using the same backend. Inherit Council `cross-surface-parity-gate-001` and `cross-surface-founder-audit-001`. This is an incremental proof, not a parity certification.

One authenticated player has one canonical state. The 2D WorkAdventure map and a 3D scene must discover the same active Elder offer, accept the same PlayerQuest, and retrieve the same private quest-linked BAR. A guest may read the offer but must not persist. A second player must not read or mutate another player's private state. Surface visuals and input may differ; semantics, ownership and consent may not.

A completed proof requires the actual two surfaces, stable actor-bound request IDs, exact retries with conflicting replay refused, concurrent writes, reload and both travel directions, isolated test identities and DB, private access checks, guest checks, mobile screenshots and server receipts. No production mutations, migrations, real mint, permissive CORS or new authority. Track implementation and verification independently.
