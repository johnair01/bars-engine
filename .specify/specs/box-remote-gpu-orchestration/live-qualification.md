# Live qualification gate (no step runs without Wendell's separate go)
G1 Authorization: written go naming provider, device, rate, hours and dollar cap. Secret `BOX_GPU_APPROVAL_SECRET` set on the host by him; per-job approvals signed with `scripts/box-gpu-approve.ts`.
G2 Credential: a provider key scoped to create/delete pods only, held by the broker side and never in Vercel env or any job. Prefer a separate project with a provider-side spend limit.
G3 Durable `JobStore` on Postgres with unique (requester, key) insert and version compare-and-set; replay the mock suite against it.
G4 Pinned recipe image by digest, license audited (the record's stop list: unclear license, CPU sufficient, no spend guard).
G5 Provider adapter passes the same suite against a recorded fake of its REST responses, including stopped-storage billing (a stopped pod can keep billing: terminate must delete, and `describe` must show no storage).
G6 Timer on the Box calls `reap()` every minute, independent of the gateway.
G7 First live run: one job, 10-minute runtime, $0.25 cap. Afterward the provider console must show zero pods and zero volumes, and billing must match the receipt.
Stop on: any resource left, billing above approval, receipt mismatch.
