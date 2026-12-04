# FC-001B artifact registry
Status: candidate; R1–R4 and R7 remain open.
## Contract
Separate immutable blob identity (SHA256, byte count) from registration identity (source, owner, media type, producing receipt, authorization scope). Multiple registrations may reference identical bytes without sharing access. Never expose a hash-only retrieval endpoint.
Trusted collector accepts bounded bytes, computes digest itself, publishes atomically without overwrite, verifies existing content before deduplication. No caller-supplied filesystem paths. Store outside job workspace; job cannot write registry. Quota, concurrent writer and crash recovery policies required before activation.
Authorized staging resolves registration against authenticated requester and exact job manifest, checks digest and size, stages read-only into isolated workspace. Reject symlinks, special files, traversal, collisions and unknown registrations. Authorization must come from existing trusted policy, not a Pydantic model.
## Smallest proof
Local synthetic byte store only; no network, service activation, host mount or authorization changes.
Test empty and binary blobs, deduplication, corruption, size limit, invalid digest, symlink rejection, concurrent publication, interrupted writes. Record exact commands, source hashes and exit codes. Separate tests for registration access, staging and collection before integration.
## Historical target
Register original ST002B4 receipt and adapter using independently authorized source transfer. Verify against Council hashes; no recreation from narrative. R6 remains open until original bytes verified.
