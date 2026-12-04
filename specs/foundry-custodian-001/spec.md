# Foundry Custodian 001
Status: draft; authorized scope, not deployment approval.
## Requirements
- Register immutable instruments and artifacts, execute Python and Node, inherit hash-pinned read-only inputs, persist outputs, publish verified Council receipts, activate qualified nonprivileged instrument releases.
- Deny changes to security policy, production credentials, self-authorization and arbitrary root commands. Independent approval for privileged changes.
- Preserve existing exact-revision Python execution, requester binding, lease fencing, idempotency, quarantine and cleanup.
## Observed baseline
Gateway probe 65b58b3b-55bc-44ff-96a3-eabb219241e0 succeeded, cleanup confirmed, host Foundry evidence invisible. Base 0181498630b91c6a0c07b8cd3d02ef3f85c364b9. Existing API normalization accepts node but access and broker reject it; broker uses a fixed Python image. Existing service runs as bars-exec. Do not weaken isolation.
## Acceptance
1. Python regression; pinned Node image; reject unknown runtime.
2. Immutable authorized artifact registry, hash/size verification, safe relative paths, read-only staging; reject traversal, symlink and unauthorized access.
3. Bounded output collection, durable artifact receipt after cleanup, failure evidence retained.
4. Nonprivileged activation only within fixed policy; no broker or policy self-update.
5. Restart, timeout, cleanup, idempotency and rollback tests.
6. Canonical Council publication with readback; no false qualification.
7. Real ST-002B.5 consumes registered ST-002B.4 receipt and adapter; independent ChatGPT retrieval of receipt and viewer.
## Deployment gate
Human approves exact reviewed infrastructure release; no root deployment from experiment sandbox. No automatic approval of arbitrary code. No production credentials in sandbox. No paid inference.
