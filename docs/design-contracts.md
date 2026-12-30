# Design contracts (Pydantic)

Source: council record `pydantic-design-contracts-wake-001` section 3. Code: `backend/app/contracts/`. Tests: `backend/tests/test_contracts/`.

A design contract is a strict, frozen, versioned Pydantic document of typed rules. It replaces prose that only a person could check.

- **Rules** (`kind` discriminator, `key` identity): `palette`, `silhouette`, `material`, `budget`, `dimension`, `rig`.
- **Provenance**: `SourceRef` (record, sha, scope) and `ImageRef` (picture, sha, region, authority). `authority="approved"` needs an author principal in `AUTHOR_PRINCIPALS`, so a model lane cannot set it.
- **Inheritance**: `DesignContract.inherits` lists parents. A child may tighten a rule with the same `(kind, key)` and never loosen it (`rules.loosening()` lists each way it did). `resolve(contract, registry)` merges parents first, keeps the parent rule where a child loosens it, and returns `conflicts` for the author gate. It also returns `findings` for stale sha pins, missing parents and cycles. It calls no model, sorts its output, and gives byte-identical results on repeat runs.
- **SurfaceBinding**: entity x surface -> contract ref, optionally derived from another binding.
- **Stage events** (`stages.py`): brief, generate_preflight, generated, assembled, verified, author_approved. `StageLog` refuses a skipped stage, mixed contract shas, differing outputs, and approval after a failed verification. `AuthorApproved` only validates for an author principal.
- **Finding** mirrors `Missing` in `src/lib/work/inheritance-gate.ts` (`requirement, tier, reason, fix`) and adds the tier `conformance`.

JSON Schema is committed in `backend/app/contracts/schema/`. Regenerate with `python -m app.contracts.schema` from `backend/`; `--check` fails on drift (a test runs it).
One schema lives elsewhere: `card_moves.py`, the typed choices behind every button on a board card, goes to `schemas/moves/card-play.schema.json` beside the other move shapes. The card draws its questions from that file and the server checks each save with it (`src/lib/board/look-app/card-play.ts`), so a choice is added in the Python table and nowhere else.

Pilots in `app/contracts/pilots/`: `mountain-passage-homestead-001` (environment; numbers from the live `homestead.js`, sha in its `SourceRef`) and `head-contract-001` (character; numbers from `council/tools/head_contract/CONTRACT.md`).

## Not built here

Measuring a GLB or a screenshot against a rule (conformance), TS profiles for `character`/`environment` in the inheritance gate, the negative fixture corpus beyond the unit cases, and the board/claim/close wiring. Those are the later steps in the wake record's section 6.

## Terms and the Raise Awareness contract

`council/terms.yaml` is the term registry. `terms.py` types it: an entry with an `id` gives a plain definition, its source, its basis (`ruled`, `recorded`, `code_only`, `undefined`), how each environment spells it (`keys`), and where two sources disagree (`conflicts`, with what would settle it in `needs`). Only Wendell locks a term, so `locked` without a `ruling` is refused. `Registry.load().holes` lists what is undefined or disputed.

`campaign.py` types a campaign: finite or infinite, one creation, its milestones, and its adventures, each an ordered string of quests. `Campaign.missing()` returns what a campaign still owes. A finite campaign needs a finish line and can be claimed. An infinite one has neither. Dates and allyship domain are optional. `custody` says who accepts its milestones: in a public campaign a met milestone names the steward who accepted it. `vibeulon` is optional and names the campaign's own vibeulon, with a reference to its look; without it players earn the standard one. `milestone_record()` turns a written milestone into the proposal `campaign_milestones.py` admits, offers fruit to and reviews. `raise_awareness.py` types a Raise Awareness quest, which names the milestone it attempts. `TERMS` maps each field that carries a game term to its registry entry, and a test fails when a new field has none. The models are drafts: Wendell has not ruled on which delivery channels an agent may use. `Quest.missing()` returns what goes back to intake; `Quest.card_gaps()` returns the card's forbidden moves nobody checked. The models check shape, authority and references. They cannot tell whether an audience or a sentence is any good.
