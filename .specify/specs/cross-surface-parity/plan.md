# Plan

1. Reuse `src/lib/wa/elder-quest.ts` and its existing room-token or session endpoints. Inspect current source, not prior audit alone.
2. Correct the shared reader to find the player's note using the stored quest provenance, including after the claim exists. Return only the authenticated actor's stable IDs.
3. Implement actor/payload-bound idempotent note creation with atomic claim and BAR persistence; keep guest preview non-authoritative and avoid assuming text equivalence means retry.
4. Wire actual 3D scene through existing authenticated backend, preserving the 2D map. Validate both surfaces and both directions on an isolated DB.
5. Maintain the inventory and publish actual evidence. Do not equate source inspection or mock tests with integration.
