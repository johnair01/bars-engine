# Tasks

- [x] Inherit Council parity gate and inspect current 2D offer, backend, authentication and 3D candidate.
- [x] Correct reader's provenance lookup and expose actor-scoped stable IDs; exercise with unit tests.
- [ ] Confirm PostgreSQL JSON query and actor isolation against isolated real database.
- [ ] Verify atomic, request-idempotent note/claim writes in real PostgreSQL under concurrent retry. Source implements request IDs; mock tests cover retry, conflict and a simulated unique-key race. Legacy callers that omit a request ID remain non-idempotent.
- [ ] Verify active quest and player identities using nonproduction fixtures.
- [ ] Connect an actual 3D scene to the canonical Elder service and retain 2D entry.
- [ ] Prove cross-surface continuity in both directions, reload, two tabs, guest and second-player isolation; capture mobile screenshots and receipts.
- [ ] Expand and maintain parity inventory for all player capabilities; mark backend and each surface independently.
