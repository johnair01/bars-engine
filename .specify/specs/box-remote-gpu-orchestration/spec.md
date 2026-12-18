# Box remote GPU orchestration 001
Ticket cmxm76wsk. Inherits records animation-literacy-rented-gpu-untapped-vein-001, animation-literacy-rented-gpu-awareness-001, and `.specify/specs/box-execution-gateway-001/`.
Status: mock-qualified. No paid resource has been created and no credential added.

## Capability versus permission
The Box gateway (`box_exec`) runs registered jobs on the broker with `network: none` and a 300 s cap. It has no path to a remote GPU, and none was added to it. This kit adds a separate lifecycle (`src/lib/work/remote-gpu/`) behind a separate opt-in. It is provider-neutral: `GpuProvider` is the only place a vendor appears.

## Lifecycle
quote/preflight → signed spend approval → durable job with lease → provision → stage content-addressed inputs → run a pinned recipe → poll → retrieve and verify outputs → terminate → independent describe → reconcile billing → receipt.
- Quote spends nothing. It checks the recipe, input sha256 addresses (blob must exist), device, runtime, rate and all-in ceilings (defaults $0.89/h, 2 h, $5 all in, from the untapped-vein record).
- Approval is an HMAC over one quote id, one idempotency key, a dollar cap and an expiry (`scripts/box-gpu-approve.ts`, run by the approver). The requesting client never holds the secret.
- Recipes are a registry. A caller names a recipe and inputs; argv, image digest, env and network are fixed. No shell, no network, no persistent volume.
- Idempotency: requester + key. Same key and quote returns the first job; a different quote is a conflict. Provision uses the job id as client token and adopts an orphan found by label.
- Write-ahead intent plus compare-and-set versions make each tick safe to repeat from any process. A crash after a provider effect resumes without a second resource or second start.
- Expiry: lease = runtime + grace, enforced by `reap()` independent of any worker. The runtime ceiling kills a runaway first.
- Teardown: terminate every resource carrying the job label, then `describe` must say gone. Failure retries, then `cleanup_failed` names the resource for a human; `retryCleanup` re-runs it.
- Reconcile: billing must be final and within the approval, else the job fails and says why.
- Receipt: canonical JSON with sha256, approval digest, output hashes, billing, cleanup flag, events. It holds no secret.

## Gateway
`box_gpu_capabilities`, `put_input`, `quote`, `submit`, `status`, `cancel`, reached through `executionTool` after the existing execution grant, plus `BOX_GPU_ENABLED=1`, `BOX_GPU_PROVIDER=mock` and `BOX_GPU_APPROVAL_SECRET`. Any other provider name is refused. Status reads advance teardown.

## Qualification (replay: `npx vitest run src/lib/work/remote-gpu`)
25 tests with the zero-cost `MockProvider`: approval forgery/expiry/wrong quote/key/ceilings, ceilings, happy path order, duplicate and conflict, concurrent workers, transient retry, retry exhaustion, permanent refusal, crash after provision, crash after start, runtime ceiling, non-zero exit, dead-worker expiry, cleanup failure and recovery, terminate that lies, overspend, delayed billing, missing/oversized/tampered data, cancel, secret absence, network none, gateway default-deny and end to end.

## Not done (each has a board ticket)
Durable store (in-memory today); a real provider adapter; an expiry timer on the Box; a concrete recipe image; hand-off into the Foundry animation workflows. See `live-qualification.md`.
