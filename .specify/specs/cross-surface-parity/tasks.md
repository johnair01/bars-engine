# Tasks

- [x] Inherit Council parity gate and inspect current 2D offer, backend, authentication and 3D candidate.
- [x] Correct reader's provenance lookup and expose actor-scoped stable IDs; exercise with unit tests.
- [ ] Confirm PostgreSQL JSON query and actor isolation against isolated real database.
- [ ] Verify atomic, request-idempotent note/claim writes in real PostgreSQL under concurrent retry. Source implements request IDs; mock tests cover retry, conflict and a simulated unique-key race. Legacy callers that omit a request ID remain non-idempotent.
- [ ] Verify active quest and player identities using nonproduction fixtures.
- [ ] Verify the 3D integration candidate `/parity/elder-village`, which embeds the existing live village and Elder panel, with an authenticated browser. The local wrapper and panel returned HTTP 200; local live scene returned 404 because the live content store is absent. No NPC proximity interaction is implemented.
- [ ] Prove cross-surface continuity in both directions, reload, two tabs, guest and second-player isolation; capture mobile screenshots and receipts.
- [ ] Expand and maintain parity inventory for all player capabilities; mark backend and each surface independently.
