# Six-face pass: speeding up the one-hand hold by working in parallel

Wendell called this pass in chat on 2026-12-24. It is the first pass on this subject.

**The question, in his words:** "If it finds you can't speed up then it needs to do a 6 game master analysis for how
to speed up by working in parallel or leveraging more agents on the work".

Ontology: not game design (the subject is how agents divide production work on an animation tool; no player-facing
design claim is made).

**Casts** (three coins, `council/iching/cast.py`): Shaman 24 Turning, no changing lines. Challenger 42 Windfall,
line 5, becomes 27 Feeding. Regent 26 Reserves, line 3, becomes 41 Spending. Architect 2 Bearing, lines 1 and 3,
becomes 36 Nightfall. Diplomat 61 Incubation, lines 1, 3, 4 and 5, becomes 50 The Cauldron. Sage 4 Fog, line 3,
becomes 18 Stale Air. The Diplomat and the Sage were cast in a second call because the first call's output was cut
off before their lines; the second cast is the one read. Daemons sent: none. Subagent tokens: 0.

## Scorecard

No earlier pass on this subject set tests. New tests are at the end.

## Anchor

One hand holds a handle on a player body, the hand comes from an approved hand source, and the hold passes the
handling contract. That one hold is the dao's sword hand and the one-handed still that Farm moves 6 waits on. The
accelerate run (record `one-hand-hold-integrate-accelerate-run-001`) found no speedup because it named a seat
measure as missing and put everything behind it in one line.

## What the faces had in front of them

- The frontier for the Chapter 1 goal ranks `anim-crux-one-hand-and-bare-hand-001` first; it readies three tickets.
- Lanes at 22:59 UTC: claude lit, 2 of 8 slots claimed, 156 tickets waiting. zo, calrunian and freebuff lit with 4,
  5 and 1 waiting and nothing claimed. chatgpt, claude-team and gemini lit, each needing its own sign-in. deepai out.
- `python3 council/strands.py` lists an open branch `claude/handhold-native-blender-001`, pull request 1409, open
  since 2026-12-13. It holds a grip recipe run on Sect Woman B in Blender, with a measuring script
  (`scripts/p4_metrics.py`) that reads each finger segment's gap to a round stick. The agent had not looked at it
  when it wrote that no seat measure exists.
- Wendell, 2026-12-24: a move is one round; hands come from handcraft first
  (`farm-moves-6-rounds-and-hands-ruling-001`). Today he also charged +5 frustration and +3 despair for duplicate
  work.

## Shaman

**The cast is hexagram 24, Turning.** What came back is one line deep. The reading sets the scale: the practice of reporting each round
has returned, and it is thin.

**The Shaman observes** that the frustration today was about steering. Wendell could not see the state of the work until he
asked five questions. More agents multiply that if each one reports the way the dao round did.

**The risk is this:** six workers who each stop reporting are six sessions he has to stop by hand, as he stopped Farm moves 6
this morning.

**The Shaman recommends** that width follows reporting. Each worker does one move, logs it, and comes back. The standing test
applies to the agent and passes: this says what has been learned about how the work was run, and nothing about a
person.

## Challenger

**The cast is hexagram 42, Windfall, becoming 27, Feeding.** More is arriving than was put in, with a duty attached: on finding
a fault in yourself, correct it. The fault is the claim that the instrument does not exist.

**Duplicate work breaks first.** A worker sees only its prompt and the repo's CLAUDE.md, and today one
session rebuilt five fixes another had merged twenty minutes earlier. Second, the kit store has no merge: two
workers who write the same kit file overwrite each other in silence. Third, an unqualified measure copied to
thirteen workers gives thirteen false passes.

**The scheduling truth is that** the line has two real joins. The hold needs a measure and a hand source. The thirteen
bodies need one body that passes. Between the joins the work is two or three wide. After the second join it is
thirteen wide. Nothing makes the joins themselves faster.

**The anti-pattern is** posting tickets to lanes and calling that parallel. With 156 tickets waiting in the claude lane, a
new ticket is a queue entry.

**The falsification test** resolves the open blocker "can step 2 start". If the measure strand and the hand-source
strand both report done and the hold still cannot be built from their outputs, the split was wrong and the work
goes back to one line.

## Regent

**The cast is hexagram 26, Reserves, becoming 41, Spending.** "You have been storing this and never named the day." Pull
request 1409 has held a grip recipe and a measuring script since 2026-12-13. The reading says to spend the store.

**These are obligations.** A move is one round, logged and reported. Hands come from handcraft first. Before
building, fetch and search for the work already done (bars-engine CLAUDE.md). A ticket names a repo or a store
asset. No worker merges its own pull request. Every worker's prompt carries the board rule.

**His lesson applies directly:** "this is a parallel process, but it's also designed to streamline the playtest
that we're doing." Work that serves the gate runs beside it. The measure and the hand source both serve the hold,
so they run beside each other and not one behind the other.

**A strand is done when** it has one named output file, one check with its result, the picture looked at by
the worker, one move logged on the ticket, and a list of what it did not do.

## Architect

**The cast is hexagram 2, Bearing, becoming 36, Nightfall.** The figure carries what is set on it and supplies no direction.
The structure below takes its direction from the frontier and the contract.

**The binary is false.** The choice offered was one agent in one line, or more agents. The third position is
strands inside this session: workers that share this container's files, each with its own files to write, joined
by this session, with one board ticket behind them. That is parallel today, without the lane queue.

**The structure is this:** three strands can start at once because none reads another's output.

| Strand | Builds | Starts from | Writes only |
|---|---|---|---|
| A. Seat measure | Skin-to-handle distance for a handle that is not round | `p4_metrics.py` from pull request 1409 | `bench/seatcheck.py` |
| B. Hand source | The baked sword grip and handcraft's Handle take as bone rotations Blender can read | `public/handcraft`, `scripts/handcraft/` | `bench/handsource/` |
| C. Arm path | Upper arm clear of the torso and reach under the limit on the dao cuts | `bench/armcheck.py`, the current film | `bench/armfix.py` |

The join is the hold on Sect Woman B, built by this session from A and B. After the join, the edge and the wrist,
which both depend on the hand. After one body passes, thirteen bodies as thirteen runs of one script.

**The risk is that** strand C works on the current hand. Its shoulder and elbow result should carry over; its wrist result
will not, and it must say so.

## Diplomat

**The cast is hexagram 61, Incubation, becoming 50, The Cauldron.** What is true here is still inside the shell, and it is
being carried by the handles. The reading is about what gets handed over.

**Three lit lanes with short queues are excluded** (zo, calrunian, freebuff), and so is the image lane. The image lane
is the right home for one piece: reference photos of the three named dao strikes, which this pass leaves out.

**His lesson applies:** a limit on what an agent may take is a starting level that rises with useful work and
careful token use. So the first width is small and each strand is one a reader can check.

**The bridge is the prompt.** Each worker's prompt is written in plain words and holds: the goal, what already exists and where, the
one file it may write, the check that says done, the rule that a question for Wendell goes to the Council Board,
and the shape of its report.

## Verdicts

| Face | Work in parallel now? | How wide? | Where? |
|---|---|---|---|
| Shaman | Yes, if each worker reports each round | Small | Where he can see it |
| Challenger | Yes, between the joins only | Two until a measure is qualified | Not the lane queue |
| Regent | Yes; the gate's work runs beside the gate | As wide as the laws are carried in each prompt | Anywhere the laws hold |
| Architect | Yes | Three now, thirteen after one body passes | Inside this session, one ticket behind |
| Diplomat | Yes | Small first, rising with the record | This session, plus the image lane for photos |

## Dissent check

The pass is not unanimous. The Challenger holds the width at two until the measure is qualified, because strand C
would be judged by a measure with guessed arm thicknesses. The Architect and the Regent would start three strands at once. The Diplomat
would also use the image lane now; the Challenger calls any lane ticket a queue entry.

## Sage

**The cast is hexagram 4, Fog, becoming 18, Stale Air.** "You are guessing where you could ask." The accelerate run guessed
that no seat measure exists. The repo could have been asked, and it holds one for a round stick, left alone since
2026-12-13.

**The Sage synthesises.** The Shaman's condition is kept: one move per worker, reported. The Challenger's two joins are kept
as the shape of the plan, and its test is adopted. The Regent's laws go into every prompt and the stored work in
pull request 1409 is the starting point for strand A. The Architect's three strands and file table are kept. The
Diplomat's prompt shape is kept; the image-lane ticket is recorded as a held next step, since the named strikes
are left out of this ticket. On the dissent over width: strand C starts, and its result is marked as measured by
an unqualified check until strand A is done. Nothing here is decided by the Sage; the positions below stand
unless Wendell flips them.

## Outputs

**Positions**

1. *Three strands run in parallel inside this session, each for one move, then report.* It did not need Wendell
   because his rulings already cover it: sense and respond ("doing work in parallel that's responding to an
   emergent need"), the Regent's lesson on work beside the gate, and the rounds ruling.
2. *Strand A starts from the measuring script in pull request 1409.* The fetch-and-search rule in CLAUDE.md
   requires it.
3. *The accelerate skill says: when a run finds no speedup, hold a six-face pass on working in parallel before
   reporting.* His words above are the ruling.
4. *Thirteen bodies fan out only after one body passes.* The Challenger's point about false passes, and the
   ticket's own finish line.

**Questions.** The pass sends none. Each candidate was answered from the record.

**Tests set, due at the next Show Up on ticket cmy1xwu680qbq9o99yz28wpjc**

- The Challenger's: if strands A and B report done and the hold cannot be built from their outputs, the split was
  wrong.
- Each strand's report names what already existed that it used.
- No two strands wrote the same file.
