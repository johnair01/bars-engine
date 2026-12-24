# The inheritance gate

Ticket `cmxoz42xi05hckv9ntog7uni6`. This is Cut & Crux strategic action 2 from record
`mcp-deterministic-remediation-cut-crux-001`: inherited knowledge is compiled into executable constraints. It adds no
framework of its own. Sources pin into the existing inheritance manifest (`src/lib/work/manifest.ts`). Components bind to
the existing live store and the asset-foundry registry (`uaf:<id>@<sha>`). Evidence is `put_picture` hashes. Box workers
receive the pin through the existing dispatcher (`scripts/box/inherit_dispatch.py`).

## What it enforces

| Code | What it does |
|---|---|
| `src/lib/work/inheritance-requirements.ts` | The compiled requirements. Profile `player-encounter-v1` holds six requirements, each compiled from a Council record and from one of the seven failures of `commons-wendell-gm-interview-specimen-001-author-failure`. |
| `src/lib/work/inheritance-gate.ts` | `compileInheritance` pins every source at its body digest (`body-utf8-v1`). `checkInheritance` reads the produced bytes itself and answers four separate tiers. |
| `src/lib/work/inheritance-boundary.ts` | Connects the gate to the MCP tools, with server readers. |
| `src/lib/work/design-contract-schema.ts` | Reads the design contract's shape from the JSON Schema the Pydantic models generate (`backend/app/contracts/schema/design-contract.schema.json`). |

Profiles `character-contract-v1`, `environment-contract-v1` and `ui-surface-contract-v1` (ticket
`cmxt8xoj508i5kv9ny9pmh785`) govern tickets with `artifactType` `character`, `environment` or `ui-surface`. Each pins
record `pydantic-design-contracts-wake-001` and holds one requirement, `<kind>-design-contract`, checked in the
conformance tier. They govern no live game by name yet, so publication and looks are unchanged for now.

The five tiers are kept apart in every receipt:

1. **Source retrieval.** The receiver sends the sha256 of each body it read. A digest that differs from the pin is
   `mismatched`. A source that changed after pinning is `stale`, and one that is gone is `missing`. A receiver outside
   the pin's scope is `unauthorized`, and a different manifest digest is `mismatched-manifest`.
2. **Executable binding.** The published bytes must load the component: its served path or its uaf ref. The component
   must be served at the sha the receiver bound. A citation that the code never loads is `cited-not-bound`. A component
   outside the allowed set is `unauthorized-target`. For the canonical unpacking, the six `UNPACKING_QUESTIONS` labels
   must appear verbatim, or the result is `reinvented`.
3. **Runtime behaviour.** The screenshots must exist in the picture store. Motion needs two distinct frames; identical
   frames are a T-pose, reported as `static`.
4. **Design-contract conformance.** The submission declares the design contract (the Pydantic model's JSON) and the
   box's signed `conformance.json` from `scripts/box/conformance.py`. The contract must have the shape the generated
   JSON Schema allows and the profile's entity kind (else `contract-invalid` or `wrong-entity`). The receipt must verify
   with `BOX_RECEIPT_KEY`, be under seven days old and clear every measured rule (else `receipt-absent` or
   `receipt-refused`). It must also measure the declared contract (else `contract-mismatch`). The shape check reads the
   schema file; full validation stays in Python on the box. On the server this tier runs in **shadow mode** until
   `CONTRACT_CONFORMANCE=enforce` is set: findings go to the receipt's `shadow` list and refuse nothing. Rollback is
   unsetting the variable.
5. **Author qualification.** The gate never grants this. A pass reads `admissible-awaiting-author`. Whatever only
   Wendell can judge is listed under `authorJudges`: no player-facing archetype choice, and an immersive interface rather
   than cards.

## The boundaries it holds

| MCP path | Rule |
|---|---|
| `post_ticket` with `artifactType` | The type's profile is pinned to `basis.inheritance`. With no manifest of its own, the pin is also `basis.manifest`, so the box dispatcher delivers and challenge-proves it. |
| `chatgpt_complete`, `POST /api/work/:id/done` | A pinned ticket finishes only with `inheritance` evidence that passes. A refusal is 412 `inheritance-missing`, with one line per missing prerequisite. |
| `close_ticket` | A pinned ticket cannot be closed around the gate. It needs the admissible receipt that completion wrote. |
| `put_live_files` | A governed game (`wendell-gm-encounter*`, `commons-orientation*`, `orientation-encounter*`, `gm-encounter*`) publishes canonical files only with a passing submission. The server then writes `<game>/inheritance-receipt.json`, and no caller may write that file. `<game>/candidate/` stays exploratory and free to publish. |
| `post_rows` | A row that names a governed live page cannot reach the author until that game's receipt is admissible and still matches the served bytes. A candidate page can never reach the author. |
| `inheritance_check` | A read-only dry run that lists every missing prerequisite before the agent tries. |

The game boundary holds even when a ticket omits `artifactType`. Omitting it skips only the early pin; it does not get
the work past publication or qualification.

## What it cannot reach

- **Native tool paths outside MCP:** a ChatGPT canvas or image, a file sent in chat, or a page hosted elsewhere. These
  cannot be intercepted. They are never canonical and never admissible here, and the gate does not claim otherwise.
- **Judgements of meaning:** whether a choice means anything, and whether an interface is immersive. These go to the
  author tier.
- **The binding check reads bytes, not intent.** A page could load a component and hide it. The runtime screenshots and
  the author look are the guard against that.
- **Governed games are a name pattern.** A new encounter under an unrelated slug is not governed until the profile's
  `games` pattern names it.

## Evidence

- Unit tests: `src/lib/work/__tests__/inheritance-gate.test.ts`, `inheritance-boundary.test.ts` and
  `inheritance-contracts.test.ts` (the two pilot contracts and a receipt signed by the box's own Python `sign()`). The negative
  fixture is the failed specimen byte for byte (shas 34fc2ffd…, a40c3078…, d0e93dbb…).
- Live, read only: `scripts/inheritance-gate-live.ts` runs the same gate against the production store. `pin
  player-encounter` compiles from live records. `check wendell-gm-encounter-001 … live:<files>` refuses the specimen as
  served, with 14 prerequisites.

## Reconciled, not duplicated

- **Context Foundry PR #1213** (open) is compact retrieval. The gate reads full bodies and does not depend on it.
- **Practice Gate PR #1423** (open) types practice at `chatgpt_checkpoint`. This gate sits at completion,
  publication and looks. They share only `READ_ONLY_TOOLS` and the route's tool list, which is a textual merge.
- **Art Gate PR #1380** (open) authorizes provider image requests. The `immersive-ui-art-direction` requirement now
  takes a record. Once #1380 is wired into a provider adapter, that requirement should take #1380's authorization
  receipt instead.
- **Foreman PR #1215** (open) runs release preflight over trusted observations. An inheritance receipt is such an
  observation; nothing here touches `tools/foundry/box`.
- **The dispatch resolver and `inherit_dispatch.py`** prove source retrieval for box workers. The gate adds binding,
  runtime and the publication and look boundaries. The pin's manifest digest equals `dispatch_resolver.manifest_digest`.

## Design-contract shadow at claim, done, close and look

Ticket `cmxt8xpb108i7kv9njq7vub8f`, in `src/lib/work/shadow.ts` beside the pipeline-discipline shadow it extends:

- **Claim, done, close.** A character or place ticket, or one pinned to a `*-design-contract` requirement, gets
  `basis.shadow.contract.{claim,done,close}`. The entry records whether it is pinned and what the conformance tier logged.
- **Look.** A look row about a character or place names `contract: "<contract_id>@<sha>"`. Without one, `post_rows`
  answers `contractShadow` and logs `[contract-shadow]`.
- **Counts.** `GET /api/work/stats?shadow=7` reports `contract` and `contractWouldRefuse` per lane.
- **Switch.** `CONTRACT_GATES=enforce` makes `close_ticket` and look rows refuse what the shadow would refuse; claim stays
  record-only. `CONTRACT_CONFORMANCE=enforce` does the same for the conformance tier at completion. Rollback is unsetting
  either variable.
