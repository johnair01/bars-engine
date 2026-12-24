# Spec: I Ching parity across consumers (Priority 0, One Oracle, Many Worlds)

game: no
assets: none - integrity repair, nothing is drawn
intake: not a game or world brief (an integrity repair of lookup code; no player-facing design changes)

## The ask

> "Connect to the canonical Council MCP and claim ticket cmx4sfc6q0141i0pdojzhnqr2. Quest: One Oracle, Many Worlds. Retrieve records/many-clocks-of-becoming-wake-up-v0-1 and execute the Priority 0 integrity repair using Spec Kit and the canonical Six Faces Council process. Reproduce the documented discrepancies before repairing them. Establish canonical I Ching parity across all consumers and complete the exhaustive acceptance tests specified in the ticket. ... Do not integrate narrative clocks until the integrity gate passes." (Wendell, 2026-12-01, project chat)

**Who it is for:** players who cast an I Ching reading, and the agents and quests that read the hexagram.
**What they feel now, and what should change:** a cast of the lines for Mutuality (31) arrives as hexagram 29, so the reading, its trigrams and its quest seed describe a different hexagram than the lines drawn. After the repair the number, lines, trigrams and Bar are one hexagram.

## Purpose

One authoritative King Wen table (`public/between/iching/hexagrams.json`) feeds every consumer, directly or through a generated and parity-checked derivative. The traditional cast and the portal draw look the hexagram up from the six lines instead of computing a binary number.

## User stories

### A cast shows the hexagram that was cast
**As a player**, I cast six lines, so the hexagram, its transformed hexagram and the trigrams I am shown are the ones those lines make in King Wen order.
**Acceptance:** lines [0,0,1,1,1,0] give hexagram 31 (Lake over Mountain); all 4096 original/mask pairs match the coin-table cast.

## Requirements

- **FR-001** `hexagramFromLines` and `linesOfHexagram` in `src/lib/iching/king-wen.ts` read the canonical JSON, and the traditional cast, `/api/daoe/cast-fortune` and the portal draw use them for the original and the transformed hexagram.
- **FR-002** The shared-core table is generated from the canonical JSON (`scripts/gen-iching-king-wen.ts`); the binary fallback that guessed 54 of 64 is removed.
- **FR-003** The six line-to-face mapping stays line 1 Shaman through line 6 Sage; authored interpretations are untouched.
- **FR-004** Invalid input (wrong length, non-binary lines, bad or repeated changing indices, ids outside 1-64) is rejected, not coerced.
- **FR-005** Exhaustive tests: 64 id/bits/trigram roundtrips, 384 single-line flips, 4096 original/mask casts, six faces, parity of app, shared core and coin table, targeted cast integration with an isolated mocked database, DB seed numbering.
- **FR-006** Historical readings are audited and reported; none is rewritten.

## Design decisions

| Decision | Choice | Whose |
|---|---|---|
| Bar id numbering | `Bar.id` is the King Wen number (seeded 1-64 from `content/iching-canonical.json`) | existing seed, verified by test |
| Authority | `public/between/iching/hexagrams.json`, copied from the council's `council/iching/hexagrams.yaml` | Wendell 2026-10-03 (the table), council |
| Historical rows | report only, no migration without evidence | the ticket |

## Contracts

`hexagramFromLines(lines): number`, `linesOfHexagram(n): Line[]`, `trigramsOfHexagram(n)`, `transformLines(lines, changing)`, `traditionalCastFromLines(lines, changing)`. Errors are `IChingInputError`. The server action and route return the same shapes as before.

## Ontology

- `design_intent`: n/a: integrity repair, no new design
- `intrinsic_pleasure`: n/a: no player-facing change beyond a correct reading
- `ontology_objects`: hexagram, trigram, line, Bar, Game Master face
- `mechanical_claims`: the hexagram is a pure function of six lines through one table
- `aqal_attention`: n/a: no quadrant design
- `agency_and_consent`: no player data is rewritten; historical readings are untouched
- `evidence_and_unknowns`: production rows were not queried; the audit is code-path based with read-only queries supplied
- `provenance_effects`: ids stored before this change came from the binary formula; they stay as stored
- `risks_and_tests`: see How we will know it failed
- `implementation_translation`: king-wen.ts, generator, three consumers, tests
- `decision_or_open_authority`: whether to remap historical rows is Wendell's and needs evidence (see the impact assessment)

## Reserved items

None.

## How we will know it failed

- **The cheap test, run before building:** `npx tsx` reproduction (scripts in the PR): shared core 54/64 mismatches, cast ids 63/64 mismatches.
- **The result that stops the work:** any one of the 4096 combinations disagreeing between the app cast and the coin-table cast.

## Definition of done

- [ ] `npx vitest run` on the new suites passes; `tsc --noEmit` and lint show no new errors.
- [ ] `scripts/local/check.sh --build` result named in the PR.
- [ ] Impact assessment and receipt filed to the store.

## Signed

- intake: shaman, diplomat (2026-12-01)
- spec: architect, regent (2026-12-01)
- clarify: sage (2026-12-01)
- falsify: challenger (2026-12-01)
- assets: regent, architect (2026-12-01)
- plan: architect, regent (2026-12-01)
- analyze: sage, challenger (2026-12-01)
