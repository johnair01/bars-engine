# The core loop, played in chat

Any player-authenticated OAuth MCP client connected to `https://bars-engine.vercel.app/api/mcp` can play a BAR's cultivation loop with a person in
chat: plant, answer the six unpacking questions, choose a move, practice it, and say whether anything shifted.

Spec kit: `.specify/specs/chat-core-loop/` in the council store (not in this repo). Ticket cmxp4cqax05szkv9nyci2but5.

## Three tools

- `play_read {game, text?, round?}` answers the BAR's state and its next moves, numbered. Pass the person's own words as `text`
  when they ask what is next. The server reads them with no model (`src/lib/lantern/unpack-read.ts`) and adds one line
  saying what it heard. It writes nothing.
- `play_say {game, say, digest}` applies one pick. `say` is a number from the list, or a move's id, with the person's
  words after it when the move asks a question: `2: a dinner where my neighbours meet`. `digest` is the one from the
  answer the person saw.
- `play_record_reading {game, digest, when, reading}` records explicitly confirmed 0–5 readings for all five elements on each side of the palette. It does not settle or mint a cultivation reward.

## What the chatting model must do

Show the answer's `text` word for word. The server renders every line, so the same picks show the same bytes on every
client. Do not reword the moves, renumber them or add moves of your own.

## Refusals

A reply that names no offered move, a question move with no words, words with no feeling the reader knows, or a stale
`digest` is refused (`isError: true`). The refusal carries the same list again and changes nothing. A stale digest
means another agent or client moved the BAR first; the refusal shows where it stands now.

## Where the state lives

Each round creates a native private `CustomBar` with stable owner/game/round identity and a generic, non-sensitive title and description. The native birth coin is minted via the existing `mintBarVibulon` in the same transaction as the unique initial insert. Replays do not mint again. Newly planted BARs respect the existing private draft capacity check; tending existing BARs does not consume another slot. No separate chat BAR table or migration remains in this candidate.

Authenticated full-scope player OAuth is mandatory. Shared Council tokens and board-read-only tokens cannot access private state. The encryption key `MCP_PRIVATE_BAR_KEY` is a separately managed stable 32-byte key encoded as 64 hex digits; owner and BAR identity are authenticated with the ciphertext. Independent MCP OAuth and player-session signing are also mandatory. Do not rotate the data key without a recovery/migration plan. No raw player content is projected into Council records or general BAR fields. Authorized play readback includes confirmed events and paired readings; completed rounds can be read by their round number. A shared or public native BAR is refused by this private-play seam.

The native BAR holds the encrypted payload and conditional update revision. An accepted choice appends to the current BAR; an explicit next round creates another native BAR while preserving earlier ones. Confirmed before/after evidence remains available whether or not economic settlement is available. Reading validation checks all five elements on each side; it does not infer or issue a reward. Birth coin and earned cultivation settlement are distinct.

Native campaign membership/goal validation, owner-scoped graph projection, general-player OAuth admission, actual PostgreSQL concurrency, live authenticated replay and existing issuance resolver integration still need qualification. No production configuration or data migration is authorized by this draft.

## Code

`src/lib/cultivation/chat/offers.ts` (what is open), `play.ts` (read, say, words, digest, refusals),
`store.ts` (native round orchestration), `native-bar.ts` (owner-bound encrypted payload and native BAR transactions). The rules themselves are the BAR cultivation contract, `src/lib/cultivation/contract`.
A move that manufactures a governed artifactType would be refused and sent to the inheritance gate
(`src/lib/work/inheritance-gate.ts`); no loop move manufactures one.

## Qualification

Run `npx vitest run src/lib/cultivation/chat/__tests__ src/lib/work/__tests__/inheritance-boundary.test.ts src/lib/work/__tests__/inheritance-gate.test.ts`.
For actual database races, start a disposable local migrated PostgreSQL instance using the repository local testing
workflow, then run `BARS_PRIVATE_CHAT_DB_TEST=1 npx vitest run src/lib/cultivation/chat/__tests__/postgres.test.ts`.
The PostgreSQL test refuses non-loopback database hosts. The OAuth gateway is currently admin-only; the general
player OAuth admission and independent signing configuration need verification before public-player rollout.
