# Spec: Friendcraft card CRM for invitations

Ticket `cmxxyp89p04bh9o99pv3ey9wa`. Origin rows: `pl-founders-names-1`, `ch1-stranger-invite-1`. Status: design, nothing built.

## Purpose

A player keeps a wide list of people they know, picks one, works an invitation through the five moves on cards, copies the finished text and sends it from their own messaging app. The app records what the player says happened.

## Sources of the rules

Rules marked **[FC]** come from `friendcraft-manuacript` (`deck/ENGINE_SPEC.md` §2c, §3b, §4; `canon/SERVICE.md` §4; `canon/DECISION_LOG.md` ruling on individual sends). Rules marked **[proposal]** are this spec's and need Wendell's yes before build.

## Design decisions

| Topic | Decision | Basis |
|---|---|---|
| What is served | The relationship. The list sorts by the state of the relationship. | [FC] SERVICE §4 |
| Ratings | The screen shows no score, rank or percentage beside a person. | [FC] §2c rule 2 |
| Who owns the record | The player's logbook, written in the player's words. Delete and export per person. | [FC] §2c rules 1, 3 |
| Showing test | The log field reads "Write what you would be willing to show them." | [FC] §2c rule 4 |
| Sending | The player copies the text and sends it. The server has no send path for this feature. | Ticket brief |
| One person per message | Each copy is made for one card. There is no multi-select copy. | [FC] individual-send rule |
| Who writes the reason | The app supplies the frame of the invitation. The player types why this person. | [FC] "the system supplies the explanation, the sender supplies the reason" |
| "Broad data" | Broad means many people with few fields each. Depth is added only for a person the player is about to write to. | [proposal] |
| Outreach board | Campaign outreach contacts (`src/lib/board/outreach.ts`) stay separate. No record moves between the two automatically. | [proposal] |

## Conceptual model

**Roster card** (wide, cheap to make):

| Field | Required | Note |
|---|---|---|
| `name` | yes | [FC] §3b door one |
| `where` | no | where they met |
| `oneThing` | no | the thing to remember |
| `youSaid` | no | anything the player said they would do |
| `tags` | no | player's own words, such as "guest", "tried the demo" [proposal] |

**Depth** (asked only when the player opens a card to write an invitation): `howLong`, `lastRealTalk`, `bondState` (Going well, Drifting, Something unsaid, Gone quiet, Just picked back up), `feelsBadAfter` (week, month, season, year). All from [FC] §3b door two. A skipped field stays empty.

**Gate to 1:1 outreach** [proposal]. The copy button stays off until the card has all of:
1. a way the player will reach them (`channel`, such as text or Signal; the app stores no address or number);
2. what the player is inviting them to, one line;
3. why this person, one line, typed by the player;
4. the showing test ticked.

**Play**, reusing the [FC] §4 shape: `id, crewCardId, headingCardId, move, draftText, copiedAt, saidSentAt?, response?, outcome?, passed`. `copiedAt` records a copy. `saidSentAt` is set only when the player says they sent it, because a copy proves nothing about a send. "No reply yet" is a closed, ordinary state.

## The five moves on an invitation

One card per move. Clean Up and Grow Up may be skipped with a tap, matching the board's move rules.

| Move | The card asks | What it leaves on the play |
|---|---|---|
| Wake Up | What do you know about them and about the last time you really talked? | facts on the card |
| Open Up | What do you want for the two of you from this? | the player's line; the six unpacking questions are one tap further |
| Clean Up | What makes you want to hedge this? | the block, in the player's words |
| Grow Up | Rewrite it so they could say yes or no to a specific thing. | the revised `draftText` |
| Show Up | Copy it, send it, come back and say what happened. | `copiedAt`, then `saidSentAt` and `response` |

## Two ways in

- **Opportunistic copy.** From any roster card: "Copy an invite". The player passes the gate (four short lines) and copies. Move cards are offered and may be ignored.
- **In-app play.** Draw a heading card, choose or draw a person, walk the moves. Same play record.

## API contracts (when built)

Server actions, signed-in player only, every read and write scoped to the caller's `playerId`:

```ts
addPerson(input: { name: string; where?: string; oneThing?: string; youSaid?: string; tags?: string[] })
updatePerson(personId: string, patch: Partial<Person>)
removePerson(personId: string)            // removes the person's plays too
exportPerson(personId: string)            // JSON of card and plays
recordCopy(personId: string, play: PlayDraft)   // refuses while the gate is open
recordOutcome(playId: string, outcome: { saidSent: boolean; response?: string; passed?: boolean })
```

## Acceptance

- A name alone creates a card.
- The copy button is off until the four gate items exist, and `recordCopy` refuses the same case on the server.
- No route, job or action in this feature sends a message.
- No screen shows a number about a person.
- Removing a person removes their plays; export returns the card and plays.
- One player cannot read another's cards.

## Out of scope

Automated or bulk sends, reminders and notifications, imports from phone contacts or mail, scores, shared records between two players, payment.

## Open decision for Wendell

Should invitations to backers and guests (a campaign ask) live in the same roster as friendships? This spec assumes one roster with a `telos` on each play, as [FC] §3 allows one person on more than one heading.

## Verification quest (when built)

Add one real person by name. Fill the four gate lines, copy the invite, send it from your phone, come back and record what happened, then export and delete the person.
