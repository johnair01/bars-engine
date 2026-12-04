# Tasks

- [x] Inherit Council parity gate and inspect current 2D offer, backend, authentication and 3D candidate.
- [x] Correct reader's provenance lookup and expose actor-scoped stable IDs; exercise with unit tests.
- [x] Confirm PostgreSQL JSON query and actor isolation against isolated PostgreSQL 16.15 (three integration tests, including rollback and concurrent retry).
- [x] Verify atomic, request-idempotent note/claim writes in isolated PostgreSQL with six concurrent identical retries and conflict refusal. Legacy callers that omit a request ID remain non-idempotent.
- [ ] Verify active quest and player identities using nonproduction fixtures.
- [ ] Finish 3D integration: a local browser exercised the real panel over a hash-verified mirror of the 3D scene with optional character assets missing; no NPC proximity interaction is implemented.
- [ ] Complete host-level proof in both directions, reload, two tabs, guest and second-player isolation; capture mobile screenshots and receipts. Local browser verified both directions between the actual shared Elder panel and 3D wrapper with isolated PostgreSQL; WorkAdventure host was not tested and the wrapper needed reopening once after a development reload.
- [ ] Expand and maintain parity inventory for all player capabilities; mark backend and each surface independently.
