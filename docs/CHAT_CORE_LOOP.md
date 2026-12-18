# The core loop, played in chat

Any MCP client connected to `https://bars-engine.vercel.app/api/mcp` can play a BAR's cultivation loop with a person in
chat: plant, answer the six unpacking questions, choose a move, practice it, and say whether anything shifted.

Spec kit: `.specify/specs/chat-core-loop/` in the council store (not in this repo). Ticket cmxp4cqax05szkv9nyci2but5.

## Two tools

- Both tools need the player's own sign-in. A BAR is private to that player.
- `play_read {game, text?}` answers the BAR's state and its next moves, numbered. Pass the person's own words as `text`
  when they ask what is next. A plain "what's next?" sent to `play_say` answers the list again too, with no refusal
  and nothing saved. The server reads the words with no model (`src/lib/lantern/unpack-read.ts`) and adds one line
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

## Where the state lives, and who can see it

A BAR holds personal emotional content, so it is private to the player who plays it.

- The tools answer only a signed-in player's own grant (OAuth). The shared council token is refused.
- State is the player's own `BetweenPrivate` row on their homeroom, key `play-<game>`, the way the first quest keeps
  its state. Another player who names the same game gets their own empty BAR, never this one.
- Nothing goes to the Council's shared records, so `read_rows`, `find_records` and the board never return a play.
- A pick saves with one compare-and-swap on the digest it answers. Of two picks racing on the same state, one wins and
  the other is refused with the BAR as it now stands. Checked on local Postgres: eight concurrent picks, one won.
- The digest hashes the events as key-sorted JSON, because Postgres `jsonb` hands keys back in its own order.

`src/lib/cultivation/chat/store.ts`.

## Code

`src/lib/cultivation/chat/offers.ts` (what is open), `play.ts` (read, say, words, digest, refusals),
`store.ts` (load and save). The rules themselves are the BAR cultivation contract, `src/lib/cultivation/contract`.
A move that manufactures a governed artifactType would be refused and sent to the inheritance gate
(`src/lib/work/inheritance-gate.ts`); no loop move manufactures one.
