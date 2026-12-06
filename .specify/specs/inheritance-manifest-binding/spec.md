# Inheritance manifest binding

## Why

140 ticket-days were spent across 120 tickets in five days on the same loop: a ticket was handed to a worker with no
record of what it inherited, the worker hunted for it, the ticket lapsed or was released, and the next worker repeated the
hunt. Three documented stages of the blocker (post_ticket could not attach a manifest, PATCH could not attach one to a ticket
already written, and the claim carried no way to prove a read) are closed by one artifact bound to the undertaking.

## What

`src/lib/work/manifests.ts` holds one typed manifest — a capability record's `ref`, the exact `bytes`, their `sha256` under
`record` (the whole stored document) or `body` (its own body), and `required` — with binding, reading, consumption and
verification against the ticket's existing `basis` JSON. No new table, no new store, no new scheduler: the queue, the claim
and the move already exist and are reused.

## Acceptance

1. A ticket authored with a manifest carries the binding digest in its `basis` at the create (one write, not a second).
2. A ready or held ticket takes a manifest through `PATCH /api/work/tickets`; a claimed, done or already-bound ticket refuses
   a different one.
3. `POST /api/work/claim` answers the bound manifest and its binding digest.
4. The worker that holds the claim records its reading (`consume`) and a mismatch names the field that differs.
5. `done` is refused (409) while a required manifest has no reading, and an optional one never gates it.
6. A receiver that did not read the manifest records a verdict (`verify`) after the reading; the reader cannot.
7. `npm run test:work-inheritance` passes with a fake db (no Postgres, no browser).

## Not in scope

Route-level tests for the work API (the shared `vitest.config.ts` include list is held by another lane), a migration, a
new MCP read tool, deployment or permission changes.
