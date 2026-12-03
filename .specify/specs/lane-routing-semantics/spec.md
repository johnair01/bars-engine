# Spec: Lane routing semantics and explicit work classification

game: no
intake: not a game or world brief (work-queue routing)

Status: built in the draft pull request named in tasks.md; the semantics wait for Wendell's review on board row
`lane-routing-semantics-1`. Follows `.specify/specs/lane-capacity-routing` (the ceiling, D-1 answered 2026-11-18).

## The ask

> "Post a Council ticket to audit and repair lane routing semantics using Spec Kit. Preserve automatic overflow for
> preferred lanes, support required lanes, improve explicit work classification and expose routing reasons. No new
> infrastructure. Use the Worlding Review ticket as a regression fixture."
> (Wendell, 2026-12-03, ticket cmx6wpbwz01pfi0pd0npj91hx)

**Who it is for:** the council sessions and coordinators that post tickets, and Wendell reading the harbour.
**What they feel now, and what should change:** a session that names Claude cannot tell whether Claude will do the
work, and a design brief can be sent to a lane that cannot do it. A poster should be able to say "this lane, and only
this lane" and "this is design work", and read back where the ticket went and why.

## Audit (repository evidence, 2026-12-03, main at b66e6db8)

1. `routeLane` (src/lib/work/lanes.ts) treats every lane list as a preference. When the named lanes are dry or at
   `DECK_CEILING` (20, ready plus claimed) it takes the lit lane with the shortest deck from every lane except zo,
   calrunian and freebuff. There is no way to ask for a lane without overflow.
2. `ticketKind` reads the title (and the brief only for picture words) and the basis rows. A design or audit brief
   whose title holds none of its keywords reads as `build`, and only `build` may enter DeepAI.
3. `pushTicket` (queue.ts) computes the route and discards the reason. The ticket keeps only `lane` and `lanes`.
4. When no permitted lane is lit, `pushTicket` falls back to `firstLitLane(order)`. For an order like
   `[claude, freebuff]` that put the ticket into Freebuff, past the Freebuff fence of 2026-12-02. Four tests in
   `queue.test.ts` failed on main because their expectations predate that fence and the row-id design rule.
5. `steerTicket` accepts any lane, including DeepAI for a design or picture ticket, and keeps the steered lane's
   followers in the order, so a later dry hand-on could pass a design ticket into DeepAI. `setLaneDry` hands a ready
   ticket to the next lit lane in its order without checking its kind.
6. `POST /api/work/tickets` and the MCP `post_ticket` silently drop unknown lane names and return only id, lane and
   state. `list_tickets` and `steer_ticket` return no reason.

## Deployed evidence (read-only, MCP `list_tickets`, 2026-12-03)

- Worlding Review 001 (cmx6wjowz01pdi0pd7qezm0v2) now rests in `claude`, claimed, lanes `[claude]`. The coordinator
  reports it was first given `deepai`; the current record shows only the later state, and this work leaves its
  assignment alone.
- Dreamsmith 001 (cmx6t0ghq01oli0pdgbqdqh86) and Image-to-Sculpt 001 (cmx6hq56z01lui0pd998m9335) both have lanes
  `[claude]`, rest in `deepai`, and failed with "lane timed out after 2700s". These are the same fault: a Claude
  request overflowed to DeepAI.

## Purpose

Keep the old automatic routing for every existing caller, and add two explicit, validated choices: required lanes that
never overflow, and a named kind of work. Every new ticket records what it asked for, where it went and why.

## User stories

### Required lane
**As a** coordinator, I want to require Claude for a ticket, so a busy or dry Claude lane makes it wait instead of
sending it to a lane that cannot do it.
**Acceptance:** a ticket posted with `laneMode: "require"` and `lanes: ["claude"]` rests ready in Claude, with reason
`required-full` or `required-dry`, whatever the other lanes hold.

### Named kind
**As a** coordinator, I want to say a ticket is design work, so its title does not decide where it can go.
**Acceptance:** `kind: "design"` keeps the ticket out of DeepAI on every path: routing, fallback, dry hand-on, steering.

### Visible reason
**As** Wendell on the harbour, I want each ticket to say why it went to its lane.
**Acceptance:** the API and MCP replies carry `route: {requested, mode, kind, kindSource, effective, reason, at}`.

## Requirements

**FR-1 Preferred lanes are unchanged.** With no `laneMode`, or `laneMode: "prefer"`, routing is the old order, ceiling,
and overflow. Unknown lane names are still dropped and an empty list still means `DEFAULT_LANES`.

**FR-2 Required lanes never leave the list.** With `laneMode: "require"`:
- the first required lane that is lit and under the ceiling takes it (reason `required`);
- if every lit required lane is full, it waits ready in the first lit one (`required-full`);
- if every required lane is dry, it waits ready in the first one (`required-dry`) and is claimable when its lamp
  comes back on;
- a dry lane hands it on only to another lane in its required list (`setLaneDry` reads `lanes`, which hold only the
  required list);
- waiting uses the existing `ready` state in the lane's own deck. No new state, no hold, no stall row.

**FR-3 Required requests are validated.** Refused with a reason (400 on the API, an error on MCP, an exception from
`pushTicket`), never replaced by Claude: an unknown mode, an unknown kind, an unknown or missing required lane, a list
that leaves no lane the kind may enter (for example design work requiring only DeepAI), and zo, calrunian or freebuff
required beside another lane (they may only be required alone, as their own rules already say).

**FR-4 Explicit kind.** `kind` is `design`, `picture` or `build`. When given it decides the kind; when absent the old
inference runs, now also reading `review`, `audit`, `spec kit` and `design` in the title as design. Inference that
classified a ticket as design or picture still does so.

**FR-5 The DeepAI bar holds on every path.** Design and picture work never enter DeepAI: routing, overflow, the
all-dry fallback, the dry hand-on and a manual steer (refused with 409). No authorized override of this bar exists in
the record, so none is added.

**FR-6 The special lanes keep their rules.** zo stays the closing lever's; freebuff and calrunian receive work only
when named alone or steered. The all-dry fallback no longer picks freebuff or zo out of a longer order.

**FR-7 Steering a required ticket.** A steer is the documented human way past a required list (the harbour drag or
`steer_ticket`). The ticket then requires the steered lane alone and records reason `steered`. A preferred ticket keeps
its other lanes after the steered one, minus lanes its kind may not enter.

**FR-8 Reasons are recorded and returned.** `basis.route` holds the record above. `POST /api/work/tickets`,
`post_ticket`, `steer_ticket`, `POST /api/work/:id/steer` and `list_tickets` return it. `GET /api/work/tickets`
already returns `basis`. Tickets made before this change show `route: null`.

## Design decisions

- **No schema change.** The route record lives in the existing `basis` JSON column, as `basis.steered`, `basis.goal`
  and `basis.costUsd` already do. The required list is the existing `lanes` column.
- **Waiting is `ready`, not `held`.** A held ticket needs an unhold and files a stall row; a required ticket in a full
  lane is ordinary queued work and should be claimed in turn.
- **Inference stays title-first.** The added design words are read in the title only, so a build brief that mentions a
  review stays a build.
- **The `done` look check** uses an explicit kind when one was posted, else its old title-and-brief test, so tickets
  from answered look rows are not newly required to carry a look.

## Contracts

`POST /api/work/tickets` and MCP `post_ticket` accept `laneMode?: "prefer" | "require"` and
`kind?: "design" | "picture" | "build"`. Replies add `lanes` and `route`. Reasons: `order`, `ceiling`, `fallback`,
`required`, `required-full`, `required-dry`, `steered`.

## Ontology

Terms only: lane, deck, lamp (lit or dry), ceiling, overflow, preferred lanes, required lanes, kind. No new game terms.

## Reserved items

- Whether the board's own answer saves (`ticketFromAnswer`) should ever post required lanes. They stay preferred.
- A harbour badge for the route reason. Not built; the data is in the replies.

## How we will know it failed

- A ticket posted with required Claude is found in any other lane without a steer in its basis.
- A design or picture ticket is found in DeepAI after this ships.
- An existing caller (board saves, harbour send, pull-now, stage road, the closing lever, the tick) gets a different
  lane than before for the same deck state, other than the fenced fallback and the review/audit titles.

## Definition of done

- The tests in `src/lib/work/__tests__/lane-routing.test.ts` and the corrected `queue.test.ts` pass.
- `scripts/local/check.sh --build` is named in the pull request with its result.
- Board row `lane-routing-semantics-1` summarizes the semantics for Wendell.

## Signed

- Architect: routing semantics and validation as above (worker ccr-lane-routing, 2026-12-03).
