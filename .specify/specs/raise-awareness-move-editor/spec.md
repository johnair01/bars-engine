# Spec: Raising Awareness move editor

Ticket `cmxxzk26304ef9o99j8lupqss`. First use: board row `pl-announce-1`. Status: design, nothing built.

## Purpose

Wendell revises an announcement or outreach text by working it through the five basic moves, then saves the approved words as his answer on the board row that asked about them.

## What exists today

- `/admin/raise-awareness` is the Raising Awareness surface in this repo (the carousel composer, spec `raise-awareness-carousel-forge`). I found no skill-tree structure for Raising Awareness in `src/`, so this spec hangs the editor under that route.
- The board page may not write rows (`POST /api/board/saves` refuses `collection: rows`). His saves are answers in `collection: questions`.
- An answer may carry a `choice` and a `steer` note, and a saved answer creates the follow-up ticket (`ticketFromAnswer`, `src/lib/work/ticket.ts`).
- `pl-announce-1` holds its text quoted inside `why`, with no `draft` field.

## Design decisions

| Topic | Decision |
|---|---|
| Route | `/admin/raise-awareness/revise/[rowId]` |
| Who | The board owner only (`BOARD_OWNER_PLAYER_ID`) |
| Source text | The row's `draft` field. When a row has none, the box starts empty and he pastes the text in. |
| Who writes | Wendell. The editor offers no generated copy and fills no move answer. |
| Save-back | The approved text is saved as the row's answer: the listed choice that means "the text stands", with the full text in `steer`. |
| Work in progress | Kept in the browser until he approves. |

## The five moves on a text

The original stays visible beside the revision at every step.

| Move | Prompt | Stored with the draft |
|---|---|---|
| Wake Up | Who reads this first, and which facts in it can you check? | the reader; a tick list of facts such as price, date and link |
| Open Up | The six unpacking questions about what you want this post to do | his six answers, each optional |
| Clean Up | What in the text are you bracing against? | the block, one line |
| Grow Up | Edit the text | the revision and a line-by-line comparison with the original |
| Show Up | Read it as the reader, then approve | the answer save |

Clean Up and Grow Up can be skipped with a reason, as on the board's tickets. A text that stands unchanged can go from Wake Up and Open Up to Show Up.

## API contracts

- Read: the server loads the row and any existing answer through `latestDoc('council', 'rows' | 'questions', rowId)`.
- Write: the existing owner-cookie `POST /api/board/saves`

```json
{ "board": "council", "collection": "questions", "docId": "pl-announce-1", "mode": "set",
  "data": { "choice": "A", "steer": "<approved text>", "savedAt": "<ISO UTC>" } }
```

No new table or route handler. The row names which option means "approved"; for `pl-announce-1` it is `A`.

## Acceptance

- Approving saves exactly the text on screen; reading the answer back returns it byte for byte.
- An answered row opens read-only and shows the saved text.
- Text over 2,000 characters is refused before the save, matching the chat answer limit.
- Nothing is sent or posted. He posts the announcement himself.
- A signed-in player who is not the owner is redirected.

## Open decision for Wendell

Is saving the approved text as your answer on the row right? The other choice is a new row carrying it as `draft`, which you would then answer separately.

## Verification quest (when built)

Open `pl-announce-1`, paste the announcement, work the moves, approve, then read the row's answer on the board and compare the words.
