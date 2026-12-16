# The core loop, played in chat

Any player-authenticated OAuth MCP client connected to `https://bars-engine.vercel.app/api/mcp` can play a BAR's cultivation loop with a person in
chat: plant, answer the six unpacking questions, choose a move, practice it, and say whether anything shifted.

Spec kit: `.specify/specs/chat-core-loop/` in the council store (not in this repo). Ticket cmxp4cqax05szkv9nyci2but5.

## Two tools

- `play_read {game, text?}` answers the BAR's state and its next moves, numbered. Pass the person's own words as `text`
  when they ask what is next. The server reads them with no model (`src/lib/lantern/unpack-read.ts`) and adds one line
  saying what it heard. It writes nothing.
- `play_say {game, say, digest}` applies one pick. `say` is a number from the list, or a move's id, with the person's
  words after it when the move asks a question: `2: a dinner where my neighbours meet`. `digest` is the one from the
  answer the person saw.

## What the chatting model must do

Show the answer's `text` word for word. The server renders every line, so the same picks show the same bytes on every
client. Do not reword the moves, renumber them or add moves of your own.

## Refusals

A reply that names no offered move, a question move with no words, words with no feeling the reader knows, or a stale
`digest` is refused (`isError: true`). The refusal carries the same list again and changes nothing. A stale digest
means another agent or client moved the BAR first; the refusal shows where it stands now.

## Where the state lives

One private database row per authenticated player ID and game name. Independent OAuth signing (MCP_OAUTH_SECRET, at least 32 characters, distinct from COUNCIL_MENU_TOKEN) and player-session signing are mandatory; private play fails closed otherwise. Shared Council tokens cannot read or mutate
these rows; neither Council records nor search indexes receive player answers. The player identity comes from the
verified OAuth token, never tool arguments. Same player across authorized clients resumes the same row; another
player using the same name sees their own independent encounter. The database unique key resolves concurrent
initial plants and conditional digest updates resolve concurrent picks. No legacy shared records are imported.

Each named game preserves completed BAR rounds; after confirming an outcome the player can explicitly plant another BAR in the same game. The digest includes completed rounds, so stale picks cannot restart them. The contract's existing mint policy remains
unchanged: this endpoint records cultivation but does not issue currency. A settlement integration must be separately
qualified against the issuance contract.

## Code

`src/lib/cultivation/chat/offers.ts` (what is open), `play.ts` (read, say, words, digest, refusals),
`store.ts` (load and save). The rules themselves are the BAR cultivation contract, `src/lib/cultivation/contract`.
A move that manufactures a governed artifactType would be refused and sent to the inheritance gate
(`src/lib/work/inheritance-gate.ts`); no loop move manufactures one.

## Qualification

Run `npx vitest run src/lib/cultivation/chat/__tests__ src/lib/work/__tests__/inheritance-boundary.test.ts src/lib/work/__tests__/inheritance-gate.test.ts`.
For actual database races, start a disposable local migrated PostgreSQL instance using the repository local testing
workflow, then run `BARS_PRIVATE_CHAT_DB_TEST=1 npx vitest run src/lib/cultivation/chat/__tests__/postgres.test.ts`.
The PostgreSQL test refuses non-loopback database hosts. The OAuth gateway is currently admin-only; the general
player OAuth admission and independent signing configuration need verification before public-player rollout.
