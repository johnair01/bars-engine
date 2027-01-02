# Spec: Neko Animation bench in the Commons

## Purpose

Give a visitor to the existing Factory **Animation manufacturing** exhibit a way to pose and animate a licensed Calrunian character in a browser, export a playable clip, and understand how a reviewed clip could become a reusable game asset. The first slice is a bounded bench; asset admission follows only after a real export is qualified.

**Practice:** Deftness Development — spec kit first, contract before UI, deterministic over AI.

## Inherited Wake Up

- Neko Animator (`neko-legends/neko-animator`) is MIT licensed. Its Vite build (`npm run build`) creates a static `dist/` site, with relative paths (`base: './'`). It imports rigged GLB/GLTF single-file, VRM and FBX; exports GLB/VRM/FBX, and saves `.nekoanim` projects. Its browser editor says files stay local. Pin a source commit and retain its LICENSE before distribution.
- The Commons live composition has `animation-desk` in the Factory at `[5.8,0,-8.4]`, with the role-clips action and a weapon-animation bench. Exhibit cards support multiple benches. Preserve both entries.
- `commons-exhibit-development-recipe-001` requires a legible invitation, meaningful interaction, actual artifact, clear continuation and a player verification path. Existing candidate status must not be mistaken for admitted animation.
- Existing benches include village role clips, dao, farm moves and motion correction. Neko is an editable key-pose/pin instrument alongside them; it does not supersede their work or Ajian Motion.

## Design decisions

| Topic | Decision |
|---|---|
| Home | Add one bench to the existing `animation-desk.interact.benches`; keep its stable ID, geometry, action, and current bench. |
| Hosting | Pin a Neko revision, build static `dist/`, host under an owned HTTPS origin/path. Verify subpath and asset loading before adding its final URL to Commons. Do not assume the live-file store can hold the application bundle. |
| First model | Select one owned or explicitly licensed Calrunian rig already available in the Foundry; pin exact GLB bytes, rig revision, permission and attribution. Offer a download/open instruction unless a tested preload adapter exists. |
| Editing | Start with Neko's documented browser UI: import the rig, pose two keys, pin a foot, preview, export GLB and optionally `.nekoanim`. Avoid a speculative URL import or iframe bridge. |
| Exit | Present a persistent Commons return link in a thin host wrapper or adjacent launch page; if wrapping changes app behavior, use an external tab and keep the Commons tab open. |
| Custody | The first version saves on the visitor's device. A deliberate later submission path validates source and exported bytes before any UAF registration; no automatic mint, canonical promotion or account upload. |
| Touch | Desktop pointer controls are the initial editing surface. On a phone, the card explains the desktop requirement and still offers viewing/return; qualify a mobile editing claim separately. |

## Conceptual model

| Dimension | Contract |
|---|---|
| WHO | A visitor/creator works with one licensed Calrunian rig; a reviewer admits a clip after evidence. |
| WHAT | A candidate animation clip and project file; the exhibit bench is an entry to the instrument. |
| WHERE | Factory / Animation manufacturing in the Commons; a static hosted Neko workbench. |
| Energy | No implied Emotional Alchemy charge or Vibeulon award from editing or exporting. |
| Moves | Wake Up discovers rig and tool; Open Up tries poses; Clean Up fixes grip/feet; Grow Up refines motion; Show Up exports and offers for review. Moves are invitations, not mandatory UI gates. |

## Interface and data contracts

### Commons bench entry (existing composition contract)

```ts
type AnimationBench = { title: string; text: string; url: string };
type Exhibit = { id: "animation-desk"; interact: {
  action: { label: string; url: string };
  benches: AnimationBench[];
}};
```

Add a `Neko animation workbench` entry with a verified same-site or owned HTTPS URL. Keep the existing role-clips action and weapons bench. Read and compare the current composition SHA immediately before a live edit; merge with that version, never overwrite a newer edit. The entry link is a navigation contract, not a new API.

### Pilot manifest (static, versioned)

```ts
type Pilot = {
  sourceRepo: "neko-legends/neko-animator";
  sourceCommit: string;
  licenseFile: string;
  model: { ref: string; sha256: string; label: string; rights: string; sourceUrl: string };
  entryUrl: string;
  commonsReturnUrl: string;
  export: { format: "glb"; projectFormat: "nekoanim" };
};
```

The manifest records a pinned licensed rig and host revision. If a `sourceUrl` is cross-origin, verify its download behavior; copying a rig to the bench host requires a separate custody/rights check.

### Candidate handoff (later stage, design contract only)

```ts
type AnimationCandidate = {
  sourceModelRef: string; sourceModelSha256: string;
  editorCommit: string; projectSha256?: string; exportedGlbSha256: string;
  clipName: string; license: string; creatorConsent: boolean;
  checks: { rigLoads: boolean; clipReopens: boolean; footContact: "pass"|"fail"|"unverified"; loop: "pass"|"fail"|"unverified" };
};
```

A later authenticated Route Handler may accept this candidate plus file through an existing authorized asset intake, if discovered and qualified. No route, database model, or Prisma migration is authorized by this first spec. Candidate provenance is not an accepted asset receipt.

## User stories and acceptance

### P1: Find the bench

A visitor opens Animation manufacturing and sees Neko beside the existing role-clips and weapons links. All links work after an updated live composition; no card controls cover the new bench at phone width.

### P1: Make a clip

A desktop visitor opens the hosted editor, imports the pinned licensed rig, makes at least two distinct key poses with one foot pin, previews motion, exports a GLB, and reopens that GLB in an independent Three.js/game receiver. The exported animation moves the intended bones with no missing textures. Keep a project export for later editing.

### P1: Leave and return

A visitor knows where their work lives, how to download it, what will happen if they leave, and how to return to the Commons. No background upload occurs.

### P2: Submit a candidate

Only after an intake route and authority are verified: a creator knowingly sends a clip for review; the receiver keeps source bytes/hash, provenance, consent, independent playback/foot/loop checks and status `candidate`. Registry admission and exhibit promotion require a separate qualified receipt.

## Functional requirements

- **FR1** Pin the upstream revision and MIT notice; audit any additional bundled assets and chosen rig rights.
- **FR2** Deploy immutable static Neko build over HTTPS and verify direct reload, subpath resources, WebGL, import and export in a real desktop browser.
- **FR3** Give a clear one-rig entry and manual import path; do not say preload works before testing or implementing it.
- **FR4** Add the Neko link to the existing animation exhibit's benches after verifying the hosted editor, preserving previous entries and Commons navigation.
- **FR5** Explain local storage/export, license, desktop input and return path at the bench edge.
- **FR6** Keep author review and UAF admission separate from a visitor's export; do not claim a vibeulon or accepted fruit from an unqualified file.

## Nonfunctional requirements and risks

- Test both a normal hosted load and a fresh tab; static chunk/asset paths, WebGL availability, memory on the selected rig, and CORS for rig downloads are real gates.
- Do not load untrusted models into a privileged Commons origin. Prefer isolated origin with narrow CSP; no authenticated Council token in the editor. Treat exported files as untrusted at intake.
- Avoid silent data loss: show save/export instructions before navigation. Large uploads, storage quota, and optional Blob custody belong to later phase.
- Preserve MIT copyright/license text alongside any distributed source and bundled ninja/sword. Check every imported animation's separate license.
- Do not claim phone editing, automatic account persistence, browser MCP agent control, or transparent registry admission until independently demonstrated.

## Verification Quest

ID `cert-commons-neko-animation-v1`, seeded idempotently as a public system TwineStory + CustomBar only when implementation work begins. Passages: find Animation manufacturing → distinguish current benches → open Neko → import the pinned rig → make two poses and a foot pin → export project and GLB → reopen GLB in independent receiver → return to Commons and report save/rights clarity. Final passage has no outgoing link; the verification quest uses the existing reward policy, not an invented export award. Frame the narrative as preparing a playable Calrunian exhibit for guests. A real browser run and author look are required before calling the bench live.

## Dependencies and references

Council records: `commons-props-exhibit-live-001`, `commons-benches-vs-exhibits-001`, `commons-exhibit-development-recipe-001`; live `commons-shared-foundation-001/composition.json` (observed SHA `0205766e706eca9c04c0e2da7a9ca8933e0ca156e1d0a10cf2d45f6efe2eb55d`, re-read before editing). Source: https://github.com/neko-legends/neko-animator (README, LICENSE, package.json, vite.config.ts). This is an Open Up build contract, not a claim that the bench has shipped.
