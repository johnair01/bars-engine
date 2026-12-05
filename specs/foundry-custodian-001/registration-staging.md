# FC-001C registration and staging
Candidate, not activated.

Registration identity is distinct from blob identity. Trusted collector binds registration ID, artifact digest, byte count, media type, source identity, owner, producing receipt (or explicitly declared external import), and policy reference. Registration is immutable; corrections create successor registrations. No digest-only public retrieval. No authority inferred from metadata or possession of a hash.

Staging requires authenticated requester, exact approved job/revision, fenced claim, and an explicit manifest of registration IDs and destination names. Trusted policy must authorize each registration for that job; default deny. Resolve and verify all inputs before launch. Stage in a fresh private directory, reject duplicate names, traversal, symlinks, special files, and size/hash mismatches. Publish complete staging atomically; mount read-only. Failure leaves no runnable partial workspace. Preserve registration IDs, digests and policy decision identifiers in evidence. Never accept policy decisions from job code.

Qualification: same digest/different owners; unauthorized lookup; stale claim; wrong revision; revoked access; duplicate destinations; corrupt bytes; interrupted staging; quota exhaustion; exact replay. Use synthetic trusted policy fixtures initially, then integrate actual broker policy and lifecycle. Fixture authorization is not production authorization.

Consolidated release: collect exact candidate commit and all R1–R8 evidence, then request independent scoped approval for that revision and reviewed runtime images. Do not change current allowlist during development. Power-loss testing only on disposable filesystem/VM; process interruption is not equivalent. Historical ST002B4 source transfer remains separately authorized and hash verified.
