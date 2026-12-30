# Work stops without reaching a decision

Wendell's rule (2026-12-02): work is not complete until it reaches a decision of his. A decision is a
row on the Council Board — a question, a position, or a dated hold. A ticket that stops moving and posts
nothing is the failure the rule names: not "no work happened", but "no one can see that it stopped".

This is the audit of the work machine against that rule: every place a ticket can stop, or a lane can stop
accepting work, without a row. It is a reading of the code, not a run; every line is cited so it can be
checked. The closing section says what was changed on 2026-12-03 and what is still open.

Files read: `src/lib/work/{queue,tick,lanes,wake,sweep,saves}.ts`, `src/app/api/work/claim/route.ts`,
`src/app/api/work/[id]/[move]/route.ts`, `src/app/api/work/[id]/steer/route.ts`,
`src/lib/close/store.ts`, `src/app/board/work/{page,work}.tsx`.

## What exists today

- Entries: a save makes a ticket (`saves.ts`), the tick files `next-look:` / `stage:` / `deck-empty:`
  tickets (`tick.ts`), a steer (`steer/route.ts`), the close (`close/store.ts`).
- Stops that already post a row: `deck-empty` (`tick.ts:203-215`) and `lifted-next-look`
  (`tick.ts:204-208`, written to the `tick` beat, not the board). Everything else below posts nothing.
- A decision row exists for work only in two ways: a worker types one by hand (`post_rows`), or a
  ticket's `result` is read on `/board/work`.

## The holes

| #  | Where work stops                                       | Row? | Fix size   |
| -- | ------------------------------------------------------ | ---- | ---------- |
| 1  | a ready ticket in a lane the tick never reads            | none | small      |
| 2  | automatic hold (3 claims, no close)                      | none | small      |
| 3  | a hold has no date, and only a token can lift it         | none | **1 line** |
| 4  | a failed ticket wakes nothing                           | none | small      |
| 5  | a dead claim in a lane with no tick                      | none | **1 line** |
| 6  | every lamp out: the ticket waits for a lamp              | none | small      |
| 7  | a steer into a dry lane is accepted                     | none | **1 line** |
| 8  | the close seals work in flight and asks nothing          | none | small      |
| 9  | a picture ends with `no look: <why>`                     | none | small      |
| 10 | the tick wants workers and starts none                  | beat | small      |
| 11 | a lane goes quiet with a full deck                       | none | small      |
| 12 | an answer older than seven days never becomes a ticket   | none | small      |
| 13 | a stop on the road is skipped at filing                 | none | small      |
| 14 | `/board/work` shows the oldest 200 and hides the rest    | none | small      |

### 1. A ready ticket in a lane the tick does not read

`tick.ts:15` `TICK_LANE = 'claude'`. The tick counts `ready` and `live` in that lane only
(`tick.ts:185-186`), wakes for it only (`tick.ts:193-197`), decides fires for it only (`tick.ts:199`),
and `wakePickupBatched` counts `lane: 'claude', state: 'ready'` only (`wake.ts:105`). A ready ticket in
`freebuff`, `deepai`, `zo` or `calrunian` (any lane reached by a steer, `queue.ts:159-170`) is therefore
never woken, never counted, never held, and never named. Its one route to a worker is the lane's own pull,
`POST /api/work/claim?lane=freebuff` (`claim/route.ts:22-30`), which needs that lane's token — so nothing at
all notices if that pull never comes.

Fix: the tick reads ready tickets per lit lane (`groupBy ['lane','state']`) and files one row per lit lane
whose oldest ready ticket has waited past `TICK_WAKE_AFTER_MS` (20 min, `tick.ts:20`):
`freebuff: 6 ready, oldest 41 min`. `wake.ts:105`'s count becomes every lane. Small block, one file.

### 2. Work is held automatically and no row says so

`MAX_ATTEMPTS = 3` and `AUTO_HELD = 'auto-held'` (`queue.ts:45-47`). `returnLapsed` holds a lapsed
claim and a stale ready ticket at that limit (`queue.ts:55-69`), and a plain release after three claims is
held too (`queue.ts:197-202`). The reason is written on the ticket, so `/board/work` lists it — but nothing
lands on the board and nothing wakes anyone. `returnLapsed` runs at the head of every tick (`tick.ts:181`)
and every claim (`queue.ts:82`), so it is where the hold is noticed, quietly.

Fix: after each of the three `updateMany` calls, when `count > 0`, file one row naming the count and ids
(`sessionWrite` to `records`, the store the close already uses). Small block, one file.

### 3. A hold has no date, and only a token can lift it

`queue.ts:193-196` writes `basis.hold = { reason, by, at }` — no `until`, so a hold never expires.
`unholdTicket` (`queue.ts:106-112`) is reachable only through `POST /api/work/:id/unhold`, and the route
checks `laneCaller` (`[move]/route.ts:35-36`), so the owner's sign-in gets 401. `/board/work`'s Unhold
button needs `COUNCIL_MENU_TOKEN` typed into the page for the same reason. This is the hole he named: a
decision only he can answer, behind a door only a token opens.

Fix, one line: the `[move]` route already has the precedent next door — `/api/work/:id/steer` accepts
`isBoardOwner()` (`steer/route.ts:23`). Add the same to `[move]` for `unhold`, `close` and `retry`.

Second half (small): write `until` into `basis.hold` and let `returnLapsed` lift a hold whose `until` has
passed — the dated hold the rule asks for.

### 4. A failed ticket wakes nothing

`move === 'failed'` writes state and result only (`queue.ts:192`). `retryTicket` needs an `aar` and
`who === 'council'` (`[move]/route.ts:50-56`), so nothing returns it without the council token, and nothing
posts a row. The failure waits.

Fix: the row-on-change of hole 2. Small.

### 5. A dead worker's claim survives in a lane with no tick

`returnLapsed` runs only from `claimTicket` (`queue.ts:82`) and `tick` (`tick.ts:181`); the tick reads only
`claude`. So a claim in `freebuff`/`deepai`/`zo` returns to ready only when something claims in that same
lane — and if its deck is all claimed, or its lamp is out, nothing claims. `laneDepth` counts ready plus
claimed (`queue.ts:19-22`), so the stranded claim counts against `DECK_CEILING` 20 (`lanes.ts:87`), and
`routeLane` sends new work there only while `depth < 20` (`lanes.ts:145`). One stranded claim, nineteen
behind it, and the lane takes no new work — for good.

Fix, one line: call `returnLapsed` in the lanes route (`/api/work/lanes`), which the board and the tick both
read. Small block in one route file.

### 6. Every lamp out: the ticket waits for a lamp

`firstLitLane` returns the last lane when every lamp is out (`lanes.ts:78-80`), and `pushTicket` uses it
when `routeLane` answers null (`queue.ts:35`), so the ticket is stored and waits. A dry lane relights after
`DRY_MS` 5 h (`lanes.ts:43`, `queue.ts:220-221`), so it is not forever — but no row says "waiting for a
lamp", and if he set the gate by hand (`MAX_DRY_MS`, 7 days) it waits a week.

Fix: `pushTicket` files a row (or a beat note) when the ticket's order had no lit lane. Small.

### 7. A steer into a dry lane is accepted

`steerTicket` (`queue.ts:159-170`) checks only that `to` is a lane; it never reads the lamps.
`setLaneDry` moves only tickets already in the lane when the lamp goes out (`queue.ts:226-233`), so a ticket
steered into a dry lane waits the full `DRY_MS` with a `basis.steered` record and no row.

Fix, one line: refuse (or hold) a steer into a dry lane — one condition on `dryLanes(db, now)`.

### 8. The close seals work in flight and asks nothing

`collectDay` (`close/store.ts:44-57`) takes every ticket done that day plus every ticket still `ready` or
`claimed` — whatever day it was made — with `reversible: false` (`close/store.ts:37,55`) and stage `next`.
So the close lists work still in flight, marks it not reversible, and asks nothing; `openClose`
(`close/store.ts:77-87`) writes it once and never revisits. This is where his rule bites hardest: the close
is the day's decision point, and the only thing it asks him is nothing.

Fix: when a close collects tickets still in flight, post one question row for that close naming the ids
(`close-<date>: N tickets still in flight — tomorrow, or done?`). Small block.

### 9. A picture ends with no look

`[move]/route.ts:61-63`: a result saying `no look: <why>` is a legal end to a picture ticket and posts
nothing; `queue.ts:179-188` keeps `look`/`draft` in the basis only. A picture can therefore end with no look
row and no row saying why.

Fix: the close's row for that day names tickets done with "no look: …", or the route refuses unless the
reason says where it is recorded. Small.

### 10. The tick wants workers and starts none

`tick.ts:221-224`: the routine API refused every start from the tick (403 "this project is paused",
2026-11-21), so `fired` is always 0 and the reason is `wants-N` — on the `tick` lane's note, which the next
tick overwrites (`queue.ts:238-241`). A beat is not a row.

Fix: file one row per day when `n > 0` and nothing was started (`tick.ts:223`). Small.

### 11. A lane goes quiet with a full deck

`laneStatus` already computes `quiet` — lamp lit, nothing claimed or finished in 24 h (`queue.ts:259-262`) —
and `laneState` shows it on `/board/work` only (`queue.ts:280-290`). A quiet lane holding a deck is
invisible unless he opens that page.

Fix: one row per day per quiet lane that has a ready deck (`freebuff: quiet 26 h, 6 ready`). Small.

### 12. An answer older than seven days never becomes a ticket

The sweep reads `recentAnswers(db, now, SWEEP_DAYS)` (`sweep.ts:10-16`), `SWEEP_DAYS = 7`
(`saves.ts:9`), and `TICKETS_LIVE` stops it looking before 2026-10-31 (`saves.ts:16`). An answer saved
without a ticket (a push that failed, `saves.ts:4-8`) and older than seven days is never swept, and nothing
else looks: it is gone silently. The spec deliberately does not re-send the hundred old saves; it does not say
they may not be counted.

Fix: one row at the close — `answers with no ticket older than 7 days: N`. Small.

### 13. A stop on the road is skipped at filing

`tick.ts:168` skips a `stop` step: "a stop is posted as a stop card by the worker that sees the third
redirect". If that worker does not post it, the strand stalls at its next stage for good, with no row.

Fix: on `'stop' in step`, file one row (`<strand>: stop at <stage>`), keyed `stage:<strand>:stop` so it files
once. Small.

### 14. `/board/work` shows the oldest 200

`src/app/board/work/page.tsx` reads every ticket in `ready`, `held`, `claimed`, `failed` — `createdAt asc`,
`take: 200`. The oldest 200 open tickets, so on a busy day the newest fall off the page, including the ticket
he just answered.

Fix: the oldest 100 plus the newest 100. Small.

## What looks like a hole and is not

- `zo` and `calrunian` receive tickets only when their order names them (`lanes.ts:141-149`): his rule
  (`zo` is the closing lever's, `calrunian` takes no overflow), not a stall.
- DeepAI is barred from picture and design tickets (`lanes.ts:94-113`): 43 of 48 failed on timeouts, so those
  tickets go to `claude`, which has a browser.
- `pushTicket` is a no-op for a `sourceKey` it already has (`queue.ts:36-37`): a double push is not work.
- The `tick` beat (`beatLane`, `queue.ts:238-241`): it is a status note for the lanes read, not a board row,
  which is exactly why holes 10 and 11 hide in it.

## What closing them needs from him

Three rulings, and every fix above follows one of them:

1. **A dated hold.** `basis.hold.until`, so a hold can expire and can be a decision ("rests until Friday").
2. **A stalled row.** One row per stall, filed by the code that sees it (`held`, `failed`, quiet lane, all
   lamps out, stop on the road) — the shape hole 2 needs for five of the fourteen.
3. **The owner's sign-in on the route.** `isBoardOwner()` for `unhold`, `close` and `retry`, as `steer`
   already has it — the one-line fix, and the door the token question is about.

The last three rows of the table are one-line changes; the rest are small blocks in one file each.

## Closed on 2026-12-03

His ruling: work is not complete until it gets to a decision row, so the row comes first. What changed in bars-engine:

- **The stalled row** (`src/lib/work/stall.ts`): one board record a Pacific day for each way work stops — `held`,
  `failed`, `wants-workers` — written through `sessionWrite` as a `records` document (`work-stall-<day>-<shape>`,
  `kind: research`, path `board/work/…`). It names the tickets, their lanes and the last note, so the stop is read on the
  board instead of found by opening `/board/work`. A second stall of the same shape the same day adds its ids to the same
  row rather than filing another. Nothing is written when the client has no store, and a refused or failed write never
  fails the move that saw the stop.
- **Hole 2, auto-held with no row**: `returnLapsed` files the row when either hold catches (`queue.ts`).
- **Hole 4, a failed ticket wakes nothing**: `moveTicket` files the row on `failed`, and on any move that leaves the
  ticket held (a release with a reason, or the release circuit breaker).
- **Hole 10, the tick wants workers and starts none**: `tick` files the row with the ids of the ready tickets.
- **Hole 3, the token door**: `POST /api/work/:id/:move` now takes the board owner's sign-in for `unhold`, `close` and
  `retry`, through `isBoardOwner()` as `/api/work/:id/steer` already did. A worker's move still belongs to its lane.
- **Hole 5, a dead claim in a lane with no tick**: `GET /api/work/lanes` returns lapsed leases before it answers, so the
  read the board and the tick both make sweeps every lane, not only Claude's.
- **Hole 7, a steer into a dry lane**: `steerTicket` refuses it with 409 and says to pick a lit lane or hold.

`src/lib/work/__tests__/stall.test.ts` covers the pure parts (one row a shape a day, ids read back off a body and
merged, nothing written without a store).

Still open: the dated hold (`basis.hold.until`, hole 3's second half), the close asking him about work still in flight
(hole 8), the picture `no look:` escape (9), a quiet lane with a full deck (11), answers older than seven days (12), a
stop skipped on the road (13), and `/board/work`'s oldest-200 cut (14).

## A release is a steer, a split or a hold (2026-12-12)

Wendell, 2026-12-12: "find a way for those bounces to be steers or breakdowns into smaller parts they can actually work
using the basic moves and the campaign and quest model." A plain `release` put the ticket back unchanged, so the next
hourly worker met the same wall (cmxk0ayai twice, cmxk1a0p8 three times, cmxkb6ihx "too big", cmxk5iadu blocked on a
pull request; each ended in a long thread). `POST /api/work/:id/release` (src/lib/work/disposition.ts) now takes one of:

- `steer`: a lane, with `result` the reason. The claim lifts, the attempt count starts over, the ticket goes first in that lit lane.
- `split`: 2 to 6 children, each `{title, brief, move, done}`, `move` one of Wake Up, Open Up, Clean Up, Grow Up, Show Up,
  plus an optional `quest` naming the parent quest. Children are tickets (`split:<parent>:<n>`, idempotent) with
  `basis.parent`, `basis.move`, `basis.quest`, a `parent` edge on the graph, and a `done:` line in the brief. The parent closes as done with `basis.split`.
- `hold: true` with `result` naming the blocker (what is missing, who has it). The hold files its stall row (hole 2 above), so it reaches the board.
  It also takes `waitsOn` (the nodes it waits on: `ticket:`, `record:`, `row:` or `goal:`), stored as `blocks` links so
  `frontier` can rank the blocker, or `holdReason` (`owner-choice`, `no-worker`, `retry-limit`, `run-failed`) when it
  waits on nothing. `steer` to `hold` takes the same two; `failed` takes `waitsOn`, or `waitsOn: "nothing"`
  (src/lib/work/waits-on.ts). A closed blocker stops counting; it does not lift the hold.

A plain release is taken only while the lane's lamp is out (usage ran out). Each disposition is kept in `basis.releases`
(last ten), so bounces can be counted by kind. The circuit breaker (MAX_ATTEMPTS) is unchanged.

## Closed on 2026-12-30: finished rounds counted as failures

The three-claim stop (`MAX_ATTEMPTS`) counted every claim, and moves are done one claim at a time, so a ticket worked as
the protocol asks was held on its third move. Five tickets in two lanes were held that way, one with all five moves on
its ledger (record `weed-three-claim-stop-counts-finished-rounds-20261230-002`).

The stop now counts claims in a row that logged no move (`idleClaims`, `src/lib/work/recovery.ts`), in the release, in the
lapsed-lease sweep, in the sweep of ready tickets and in what a steer or a read answers. `attempts` still rises on every
claim, because it is also the claim's fence. Three claims in a row that log nothing still hold the ticket. The stall
record no longer sends anyone to `/board/work`, a page that was never on main: it names `steer_ticket` and the Council Board.
