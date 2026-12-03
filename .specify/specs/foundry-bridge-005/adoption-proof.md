# Bridge 005C — durable inert instrument adoption (draft proof)
Inherit Bridge 005 spec, PR #1186 and records/foundry-cultivation-bridge-005-proof-015. The tested boundary is a local POSIX store under an exclusive trusted installer identity, with trusted ancestors, not a runner-writable directory. This is not a deployment mechanism or runtime sandbox.

## Contract
- Explicitly provision a per-operation private store with revision zero; missing or corrupted state is not silently reinitialized.
- Acquire exclusive per-operation lock, read and verify prior state and stored bytes, validate the two signed role-specific release signatures and revision/expiry against the trusted policy.
- Stage immutable inert artifact bytes and signed envelope, hash and read back both, sync files and directory, then atomically replace the one active pointer with revision, artifact/manifest/envelope hashes and previous artifact reference.
- Read back durable state before success. No execution authority; never unpack archives, import artifacts or run code. Prior bytes remain available; restoring them requires a new higher signed revision. Per-artifact bound 64 MiB maximum, policy may be lower; total retention/quota remains unimplemented.
- Known pre-commit failure preserves prior active state; uncertain post-commit result is unknown, not false rollback. Process kill leaves lock; do not steal by age. Reconciliation must be performed by a trusted operator after verifying no active installer, durable state, expected release, current policy and audit record. No automated unlock or recovery yet.
- Reject corrupted artifacts and envelope, symlinks, untrusted directory permissions, path traversal and overlapping attempts. Trust installer identity, ancestors and local filesystem; do not treat these checks as containment against same-UID malicious execution. Readback verifies hashes and correspondence, not renewed signatures, revocation or authorization. Neither receipts nor state hashes alone authenticate provenance against a hostile installer.
- Test-only checkpoint callback remains local and cannot be supplied through a ticket.

## Native local proof
Node 22.16.0, 11 new tests plus 26 inherited tests, 37/37 passed. Two real child-process SIGKILL tests, before and after active-pointer commit, preserve the expected version and leave the lock. No physical power-loss, VPS filesystem or multi-host execution guarantee. Synthetic signed test artifacts only; zero inference. No production trust keys, release publication, execution, queue claim, deployment or qualification.

## Next
Establish actual operator-held trust roots and independent review; add authenticated adoption receipt with ticket binding, trusted time and revocation, safe reconciliation/lock protocol, total disk budget and retention, verified complete dependency package, runner privilege separation, activation policy and worker integration. Audit actual installed worker before bootstrap; no arbitrary shell or self-update from ticket text. Formal Council and shipping gates pending.
