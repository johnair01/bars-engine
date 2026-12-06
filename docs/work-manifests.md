# Work inheritance manifests

A work ticket can carry the artifact it inherits, so the worker that takes it reads what the ticket names instead of
hunting for what it means. That hunt is the recurring stall: one ticket took 140 ticket-days of dispatch before any of it
was written down (`council/research/strand-braiding-recurring-blocker-audit-001.md`).

## What a manifest is

```json
{
  "ref": "records/capability-export-resident-activity-v1",
  "sha256": "<64 hex>",
  "bytes": 1452,
  "profile": "record",
  "required": true
}
```

`ref` names one capability record, `bytes` is its exact size and `sha256` is the digest of those bytes under `profile`:

- `record` (the default) is the whole stored document, as the board store holds it;
- `body` is that document's own body.

The same bytes have two digests under the two profiles (a 614-byte body against a 1452-byte record). A digest is never
reused across them, and a reading that names the wrong profile is refused with `profile` as the field that differs.

`required` defaults to true: a required manifest that the worker never recorded a reading of stops the ticket's `done`.
Set it false for evidence that is useful but not a gate.

## The loop

1. **Bound.** The manifest is written with the ticket, at `POST /api/work/tickets` (or MCP `post_ticket`), or attached to
   a ready or held ticket with `PATCH /api/work/tickets`. Binding computes the binding digest over the manifest's own
   values and is guarded: two sessions cannot both bind, and a bound manifest is never replaced. A different artifact needs
   its own ticket or a steer. A claimed or done ticket cannot be bound: the manifest is bound before a worker takes it.
2. **Received.** `POST /api/work/claim` answers the ticket with its `manifest` and an `inheritance` summary.
3. **Read.** The worker that holds the claim reads the artifact, computes its own digest, and records what it read:
   `POST /api/work/:id/manifest {"consume":{"ref","sha256","bytes","profile"}}`. The reading must match the binding
   exactly; a mismatch is refused and names the field. A heartbeat may re-send the same reading; a second, different reading
   is refused.
4. **Done.** A ticket with a required manifest and no reading refuses `done` with 409, naming the reading route. This is the
   gate: the worker does not finish work it never read.
5. **Verified.** A receiver that did not read the manifest reads the same artifact and records its verdict:
   `POST /api/work/:id/manifest {"verify":{...}}`. The reader cannot verify its own reading, and the verdict is recorded
   after the reading, so `consumed` proves a read and `verified` proves a second, separate session read the same bytes.

`GET /api/work/:id/manifest` answers the bound manifest, its binding digest, the reading and the verdict for the claiming
lane, the council token or the board owner's sign-in.

## Known limits

- The worker reads the artifact by its own path (the board store, or MCP `read_rows`); the manifest route proves that it
  reported the same values, not how it read them.
- The reading and the verdict ride in `basis` (`basis.manifest`), the ticket's existing JSON, so there is no migration and no
  new store. The binding and receipts are JSON on the row: they are not a foreign key, so nothing at the store level refuses
  a manifest that names a record which does not exist.
- A whole record over the store's 5MB response limit cannot be read with `read_rows` today (`prisma-p6009-response-size-fix`
  is open); a manifest that names one cannot be consumed through that path yet.
- The route wiring is type-checked but has no CI test: the work route tests sit outside `vitest.config.ts`'s include list,
  which another lane currently holds. The core is tested by `npm run test:work-inheritance`.
