# Plan: Neko Animation bench in the Commons

## Scope and sequence

1. **Recover/pin**: inspect the latest Commons composition and active animation work; choose one registered licensed rig with an editable skeleton; record exact source and Neko commit. Confirm whether the existing Vercel project or an isolated static host can serve `dist/` without live-store size assumptions.
2. **Build and qualify instrument**: fork/vendor the pinned MIT source in an owned deployment repository or build location; `npm ci && npm test && npm run build`. Keep LICENSE. Publish a candidate static host; test reload, relative assets, WebGL, rig import, IK/pin, GLB and project exports. Retain upstream attribution.
3. **Design visitor edge**: a short invitation, source model download and instructions, explicit local-only save, return URL, and desktop indication. The editor remains the full tool. If the editor cannot safely carry a return control, use the Commons opener with a separate tab.
4. **Compose Commons entry**: read live composition immediately before edit, add exactly one `interact.benches` entry to `animation-desk`, preserve all prior entries and other concurrent edits. Publish through existing live-file mechanism with a version/undo receipt; verify from the card at desktop and phone widths.
5. **Verify**: seed the verification Twine quest and check its idempotence. Walk a new visitor path, export a clip, reopen in an independent game receiver, check foot contact and loop where applicable, and show the candidate to Wendell. Record source hashes, screenshots, browser/phone limitations, and author response.
6. **Later admission**: recover an existing authorized asset intake before adding an upload API. Specify candidate receipt, permissions and review; only after approved checks register an immutable animation revision and link the accepted ref back to the exhibit. Do not silently promote.

## Architecture and file impacts

- Existing Commons live file: `commons-shared-foundation-001/composition.json`, only the `animation-desk.interact.benches` addition in the first deploy.
- Hosted editor: pinned Neko static build, preferably isolated from authenticated Commons; a small launch/return wrapper and a pilot manifest. Exact host and paths resolved in Wake Up before code.
- Spec authority: `.specify/specs/commons-neko-animation-bench/{spec,plan,tasks}.md`.
- Verification quest: follow `.specify/specs/cyoa-certification-quests/` and its idempotent seed pattern, implemented with the bench. No Prisma change in pilot.
- Assets: reuse pinned UAF rig bytes; exporting a candidate does not mutate UAF.
- No new route or server action in the pilot. If a later upload is chosen, define authenticated Route Handler input/output, limits, Blob custody, consent and quarantine before building the UI.

## Qualification gates

| Gate | Evidence |
|---|---|
| Source | Exact upstream commit, license notice, model UAF ref/hash and use rights |
| Hosting | HTTPS fresh load and reload, all chunks/assets resolve; no privileged token exposed |
| Editor | Two keys + pin work on the chosen rig, project saves, GLB exports and reopens elsewhere |
| Commons | Existing role-clips/weapon links still work; Neko reachable; return path and phone card tested |
| User | Verification quest completed with actual artifacts and author look; candidate remains candidate |
| Admission | Separate native custody and receiver receipt before any asset is called accepted |

## Rollback

Remove only the new bench entry by reverting the specific Commons live revision if necessary, retaining earlier entries and host evidence. The static host can remain unlinked as a candidate. Never delete a visitor's local export.
