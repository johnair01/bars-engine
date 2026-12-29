# The core loop, played in chat

Any player-authenticated full-scope OAuth MCP client connected to `https://bars-engine.vercel.app/api/mcp` can play a
BAR's cultivation loop with a person in chat: plant, answer the unpacking questions, choose a move, practice it, confirm
an outcome, and record explicit before/after readings.

Spec kit: `.specify/specs/chat-core-loop/` in the Council store. Ticket cmxp4cqax05szkv9nyci2but5; private persistence
ticket cmxq915fl06g1kv9nadn4lwo9; downstream integration ticket cmxq8fi9q06efkv9nb8r4hgtf.

## Three tools

- `play_read {game, text?, round?}` answers the current round's state and moves, numbered. Pass the person's own words as
  `text` when they ask what is next. The server reads them with no model (`src/lib/lantern/unpack-read.ts`) and adds one
  line saying what it heard. It writes nothing. A completed earlier round can be read with `round`.
- `play_say {game, say, digest, goalId?, campaignId?}` applies one pick. `say` is a number from the list, or a move's id,
  with the person's words after it when the move asks a question: `2: a dinner where my neighbours meet`. `digest` is the
  one from the answer the person saw. Optional `goalId` must name a native `LensGoal` owned by the signed-in player;
  `goalId`/`campaignId` bind on the first plant and stay fixed on the native BAR.
- `play_record_reading {game, digest, when, reading}` records explicitly confirmed 0–5 ratings for all five elements
  (`wood`, `fire`, `earth`, `metal`, `water`) on both `satisfied` and `dissatisfied` sides. `when` is `before` (before
  practice) or `after` (after a confirmed outcome). Existing confirmed readings cannot be rewritten.

## Settlement

Readings are evidence first. On the `after` reading, the server calls the existing satisfaction issuance resolver
(`mintsVibeulon` in `src/lib/board/charge.ts`) with the confirmed outcome and the summed readings. Only
`shift_confirmed` can be eligible. An eligible event records a settlement state `pending` on the native BAR, then
reconciles once through `mintBarVibulon` with source `cultivation_settlement`, guarded by the exact encrypted revision
and the `VibulonMark` for that source. A mint failure leaves the confirmed reading and `pending` state durable; a repeat
`after` reading or the next move retries reconciliation. The BAR's birth coin (`bar_mint`) and the earned settlement coin
are distinct: one eligible event gets at most one settlement coin. A non-confirmed outcome records `ineligible` and
issues no coin. The design move energy delta is never used as a payout amount.

## Specimen and simulated provenance

The Architect dice-generated specimen is exercised in tests as desired Poignance (water satisfied), present Apathy
(earth dissatisfied), proposed reservation Insignificant, move/subgraph `earth_water` Reopen Sensitivity (energyDelta
-1). Its simulated provenance stays in the game name/context and evidence; `before` and `after` readings are explicitly
human-confirmed fields and are never filled by a simulated or model-generated reading.

## What the chatting model must do

Show the answer's `text` word for word. The server renders every line, so the same picks show the same bytes on every
client. Do not reword or renumber the moves, and do not write a reading unless the person confirmed it.

## Refusals

A reply that names no offered move, a question move with no words, words with no feeling the reader knows, or a stale
`digest` is refused (`isError: true`). The refusal carries the same list again and changes nothing. A stale digest means
another agent or client moved the BAR first; the refusal shows where it stands now.

The play tools require a signed-in player (`who.via === 'oauth'`), a full-scope player grant, independent OAuth and
player-session signing (`privatePlayAuthConfigured`), and `MCP_PRIVATE_BAR_KEY`. Shared Council tokens and read-only
OAuth grants are refused before any private state is read or written. Another player's game name resolves to their own
owner-scoped BAR; their copy of a digest is refused, and copied or wrong-owner ciphertext fails authentication.

## Where the state lives

Each round is a native private `CustomBar` with stable identity `cult-` + sha256 of owner, game and round, a generic
title/description, `visibility: 'private'`, `creatorId` owner, and `rootId` pointing at round 1. The encrypted
`NativePayload` in `inputs` uses AES-256-GCM with AAD binding the format, owner and BAR id. The exact encrypted `inputs`
string is the revision: every tend is a conditional update on it and every new-round insert is fenced on the previous
round's unchanged revision. The native birth coin comes from existing `mintBarVibulon` in the same transaction as the
unique initial insert. A prior `bar_mint` mark prevents a second birth coin. No separate chat table or persistence layer
stores new play state. Existing owner-private BetweenPrivate play rows remain untouched. If a player reopens an old game before deliberate migration, its valid event history is read for them and mutation is refused; missing, duplicate or damaged history is not replaced by a blank native BAR.

`by` keeps owner-only executor provenance, is never shown in an answer or included in the digest, so two clients show the
same bytes. Optional `goalId`/`campaignId` bind onto the native row (`lensGoalId`, `campaignRef`) when present. No raw
player content is projected into Council records or general BAR fields. Earlier rounds stay available via `play_read`
with `round`; after a refined outcome, `new_bar` starts another native BAR while preserving completed rounds.

`MCP_PRIVATE_BAR_KEY` is a separately managed stable 32-byte key encoded as 64 hex digits. Do not rotate it without a
recovery/migration plan. Shared or publicized native BAR rows are refused by this seam.

For a carried Commons NPC seed, the deterministic native seed id is the game id and the very same CustomBar row is planted. The source row's owner, private status, quest provenance, unplanted state and selected campaign plot are fenced at the first transaction. Original title, intention, metadata and attachments remain. Sources cannot be replanted, retargeted, or duplicated via new_bar. The authenticated Commons route exposes only owned seed projection, actual attachable campaign choices and offered native actions, not a raw private event history. An EA settlement remains distinct from a legal campaign Show Up harvest.

## Boundary and remaining dependencies

`role-orientation` progression beyond native goal/campaign binding stays out of this seam. Native character/role
orientation depends on the existing author ruling and downstream integration ticket `cmxq8fi9q06efkv9nb8r4hgtf`.
Deployment configuration (`MCP_OAUTH_SECRET`, `PLAYER_SESSION_SECRET`, `MCP_PRIVATE_BAR_KEY`) and live deployed MCP tool
qualification are not performed by this repository change.

## Code and qualification

`src/lib/cultivation/chat/play.ts` (read, say, words, digest, refusals), `store.ts` (native round orchestration and
reading admission), `native-bar.ts` (encrypted native BAR transactions), `settlement.ts` (existing issuance resolver
adapter), `auth.ts` (signing isolation). The three play tools are registered in the Council MCP tool registry
(`src/lib/mcp/council-tools.ts`) and handled by the real route in `src/lib/mcp/council-route-api.ts`. `tools/list` and
`whoami` advertise the same play schemas to every caller; the call-time auth gate refuses shared Council tokens,
read-only grants and other non-player callers before any private state is read or written. The rules are the BAR
cultivation contract in `src/lib/cultivation/contract`.

Run `npx vitest run src/lib/cultivation/chat/__tests__ --exclude '**/postgres.test.ts'`. For database races, use a
disposable local migrated PostgreSQL and run `BARS_PRIVATE_CHAT_DB_TEST=1 npx vitest run
src/lib/cultivation/chat/__tests__/postgres.test.ts` (non-loopback hosts refused).
