# Plan: Dreamsmith 001

## Constitution check

- Mechanics claim reality: the graph tracks only what the player reports or confirms.
- Players author personal meaning: Wonder is where a sentence points; the player says what they felt.
- Evidence authority: a system trace records transitions and never why they mattered; AI output is a proposal.
- Intimate disclosure is not progression currency: words never change ranking, and ranking reads no words.
- Dual track: the no-AI path is the baseline, not a fallback.
- Depth over flatland: the ranking is never shown as numbers to the player; the crossroads shows moves as places.

## Approach

Model first, build later. The reference trace (`reference-trace.ts`) is a pure TypeScript model of the graph with
twelve demonstrations. It imports two real modules only to prove compatibility (the `OAG2.` decoder and the
quest-grammar lexicon). A later build ports the model into the parent Dreamsmith kernel; this kit does not choose
that kernel's file layout.

## Mapping the reference trace to existing primitives

| Trace piece | Existing primitive |
|---|---|
| `ONTOLOGY_V1.sheng`, `.ke`, `.routing` | `shengCycle`, `keCycle`, `routingTable` in `game.jsx` |
| `polarityLabel.fear` | `CHANNEL_META.fear` in `src/lib/alchemy/alchemy-graph.ts` |
| nodes `channel` → `done` | phases `phase2` → `phase6-done` |
| `confirm` | `handlePhase5StateConfirm` |
| `name` | `phase5-name-claim`, `closeNamingCard` |
| `harvest` | new; the game keeps threads but never asks to keep a note |
| crossroads branches | `handleFlowForward`, `handleTempering`, `handleGoDeeper`, branch, recheck |
| `stack` and `depth` | `blockStack` and `returnFromBlock` |
| `pause` / `resume` | `handlePauseHere`, `handleResumeFromPause` |
| claim prior | `CustomBar` with `type: "claim"`, `evidenceKind: "self-named"` |
| unresolved prior | the idea behind `openThreads`, widened to any confirmed note |
| `adminView` grant | the privacy ticket's player grant (not yet built) |

## Excitement-directed belief candidates (council drafts, not for the game yet)

Investigated apart from the Wonder stems, as ticket 3 asks. The only Excitement wording in the record is
`unpacking-walk.ts` ("Excitement is what fear becomes when you want what might happen") and `elements.ts`
("Excitement = Fear interpreted as opportunity"). Drafts in that spirit, one per lens, marked as the council's:

- red: "I can feel the edge of what might happen, and I want to step up to it."
- orange: "The unknown in my plan has turned from a hole into an opening I want to test."
- green: "What could happen between us now feels like something I want to find out."

They are not added to `game.jsx`. Whether Metal gets Excitement sentences beside the Wonder ones is canonical prose
and waits for his ruling in a later round.

## Files touched

Only `.specify/specs/dreamsmith-001/`: `spec.md`, `plan.md`, `tasks.md`, `verification.md`, `reference-trace.ts`,
`reference-trace.out.json`, `branching-graph.html`, `branching-graph.png`.

## Order

1. Look row with the picture (this round).
2. On his answer: the parent's kernel takes the model, with the privacy ticket's grant in place first.
3. Separately: the Excitement candidates, the admin-page grant, the missing T4 test.

## What Wendell does, and when

Answers the look row `dreamsmith-graph-look-1` on the Council Board when he has a minute. Nothing else waits on him.
