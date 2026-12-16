# Q03.1 browser activation gate

This is an operator checklist, not activation authorization. Do not approve or deploy a revision until the following gates pass. Use the existing broker and gateway only.

1. Review the exact PR head, its CI and staged broker tests. Keep the previous service revision and approval lists recoverable.
2. Provision a digest-pinned Node image with Chromium, bash, PostgreSQL server/client, git, curl, required shared libraries and usable loopback. Provision sealed dependencies for the exact lockfile and schema, including generated Prisma client and Playwright. Verify actual UID mapping and executable paths. No install or external network inside the job.
3. Prove browser-specific writable state is quota-bounded, source/dependencies remain read-only, host isolation and cleanup/recovery hold, and the local dev bootstrap does not try to write elsewhere. The profile reserves up to 3 GiB RAM, 2 CPUs, 256 processes and 512 MiB tmpfs; host storage quota must be verified separately. Do not activate on an unproven host.
4. Resolve remaining external assets (notably the 3D CDN), then exercise First Spark with the real isolated browser and database. Require full assertions, actual original evidence bytes, and cleanup. Receipt transport embeds at most 384 KiB raw originals; partial custody is not full qualification. Do not silently discard required stills or use hashes as substitutes for bytes.
5. Only after authorized host staging/activation and deployment approval, align the exact commit in both approval lists and registry. Verify the live gateway capability and its actual caller schema. Never substitute an impersonated caller or grant arbitrary command execution.
6. Submit a fresh authorized qualification attempt using the existing registered argv, fixed cwd, timeout, unique idempotency key and exact approved revision. Recover the terminal receipt through box_status; verify claim, revision, receipt hash, original byte hashes and verdict. Publish consented evidence through the existing Council workflow. Restore previous service/approvals if activation fails.

Not yet proven: writable Next/Prisma state compatibility, browser image/dependency provisioning, storage quota, full evidence custody on real screenshots, vendored 3D assets, actual host activation, Qualifying-specific manifest. No claim of operational readiness.
