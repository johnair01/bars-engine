# bars-engine Development Guidelines

Auto-generated from all feature plans. Last updated: 2026-03-08

## Questions for Wendell go to the Council Board

Every question whose answer changes what gets built goes through the six faces' reach test and onto the Council
Board, https://bars-engine.vercel.app/board/council, never into chat. This holds in every session, mid-build,
and for any worker a session starts.

- Run the reach test first (`reach_test` in `council/faces.yaml`; the skill is `.claude/skills/six-faces/`). A
  question the record can answer becomes a position that stands unless he flips it.
- Board rows are written in the council's home repo, `wendell-britt/six-faces-council`, as rows posted with
  `board/post_rows.py` that a session lands on main with `python3 board/live_pull.py` (no Action runs since 2026-11-02). Its `AGENTS.md` holds the full rule.
- A chat reply says what changed. For every look or question it names, it draws the card (`show_look` with the row
  id) and gives that row's own link, `https://bars-engine.vercel.app/board/look/<row id>`, never the board's front
  page. Wendell, 2026-12-26: "all looks should be put in the and as a separate card in the chat or with a link that goes
  right there". It ends without a question.
- A worker sees only its prompt and this file. Put this rule in the prompt of any worker that might ask him
  anything.

## Test locally before you push: there are no Vercel previews

Since 2026-11-04 Vercel builds production only (merges to `main`); a branch gets no preview. Every session starts,
tests and shows its change locally. Full procedure: [`docs/LOCAL_FIRST_TESTING.md`](docs/LOCAL_FIRST_TESTING.md).

- Start: `scripts/local/dev.sh dev` (local Postgres, a database for this workspace, `next dev` on a free port; prints
  the URL). Sign in as `admin@admin.local` / `password`, or player id `test-admin`. Stop: `scripts/local/dev.sh stop`.
- Before pushing: `scripts/local/check.sh --build`. It replaces the Vercel preview as the build check;
  name the command and its result in the pull request.
- Show Wendell: a cloud session's `localhost` is the container, which he cannot open. Take pictures with
  `AS=test-admin OUT=/mnt/project-files/looks/<name> scripts/local/dev.sh shot /page ...`, read them yourself, then
  attach them or carry them into a look row. On his Mac (Remote Control) give him the `http://localhost:<port>` URL.
- Never point local runs at production. A dev server refuses a non-local `DATABASE_URL` and a local build skips
  `prisma migrate deploy` on one; `BARS_ALLOW_REMOTE_DB=1` is for a deliberate, named exception only. Do not run
  `vercel env pull` to get a database, and do not create hosted preview deployments as routine testing.
- A change that only Vercel can show (middleware, crons, Blob, Vercel-only env) says "needs hosted check" in its pull
  request; the options are in the guide, section 7.

## Ship by queue of five: do not merge your own pull request

Wendell, 2026-11-04 (council board `lf-daily-ship`, answer A). Every merge to `main` is a production build, so threads
no longer self-merge in bars-engine. When `scripts/local/check.sh --build` is green and no look gates the pull request
(`board/answered.py --repo johnair01/bars-engine --pr N` in the council repo; without `--repo` the number reads as a council PR), mark it ready for review and add the `ship-next` label, then run
`python3 scripts/ship-queue.py --join` and do what it prints. Under five, or when another chat has the batch, stop. When it
names a batch ticket to claim, the read is yours: claim it with `work_begin` and convene the six faces without being asked.
Wendell, 2026-12-24: "Change the daily ship to a queue. We'll start at five". The ship question then goes to him, and on
his yes one shipping session merges the batch (`docs/LOCAL_FIRST_TESTING.md` section 7).
Only an urgent fix (production down, payment or sign-in broken) merges straight to `main` by hand, and its description
says why. Council pull requests are unchanged.

## Finish the piece; hand off past 700,000 tokens

A PostToolUse hook (`.claude/settings.json`, `council/tools/context_size.py --hook`, a copy of the council's) adds the
handoff order to every tool result once the session rereads 700,000 tokens a call (raised from 250,000 on 2026-12-23, Wendell: "It's an hindrance now more than a help"; the hook also keeps a per-call log, `usage-audit/calls/`). Under the line, keep working. Past it, finish the piece, record the work in
the repo and on the board, send the coordinator the handoff, drop PR watches and resolve. Why: council #272.

Wendell, 2026-10-04: *"If you need rulings from me this should've gone to the council?"*

A second hook holds a report that ends in a list of undone work (`council/tools/open_items.py --hook`, on Stop, SubagentStop and a
worker's hand-back; Wendell, 2026-12-25: "This should trigger another loop"). Each item under "Not done", "Not tested", "Left out"
or "Limits" ends done with evidence, blocked with its ticket, out of the ask with the reason, or named as his decision. The hook
refuses twice, lets the third try through and tells him; every worker gets the rule at its start. Known misses are listed in the file.

## Lane slots grow; a refusal is a fault to fix

Wendell, 2026-12-24: "This isn't a fixed number", then "This isn't up for interpretation harden the contract so you
don't make that mistake again". Every chat that asks for a ticket opens its own slot, up to the lane's ceiling (8, or
`WORK_LANE_CEILINGS`). The rule is `LANE_SLOT_RULE` in `src/lib/work/lanes.ts`, tested on every lane. If `work_begin`
answers `no_slots_available` below the ceiling, that is a bug: fix it. Never tell him the lane is full below its ceiling.

## UI Work — Read First

**Before any UI work:** Read [`UI_COVENANT.md`](UI_COVENANT.md) at the start of every session.

Session-start prompt for AI UI work:
> "Read `UI_COVENANT.md` before writing any UI code. Apply the three-channel encoding system (element=color, altitude=border, stage=density). Use CSS classes from `src/styles/cultivation-cards.css` for all game aesthetic. Use Tailwind only for layout. Reference `src/lib/ui/card-tokens.ts` for all color values."

### Every game interface cites the UI Bible

Wendell, 2026-12-25: "Every game interface fails if it doesn't cite the UI bible in its components". Nobody has to mark the
work: a hook says the rules when his words or a file you write show interface work, and `scripts/local/check.sh` fails a new
interface file that cites none. Run `node scripts/ui-bible.mjs --brief`, build from `public/ui/bible.css`, add a missing
piece there, and cite with `@ui-bible <record id>`. Rules: `src/lib/ui/ui-bible.json`; how it works: `docs/UI_BIBLE.md`.

## Project Ethos

BARs Engine is built on **Integral Theory** (AQAL). This gives the project a moral center strong enough to navigate the tensions of AI-augmented creative work. If you are ever unsure about a design or implementation choice, check it against the four quadrants (I/We/It/Its) and the developmental stages.

### Core Principles for AI Agents Working on This Project

> Embody the [Deftness Skill](.agents/skills/deftness-development/SKILL.md) in all implementation decisions.

1. **Emotional energy is fuel, not judgment.** The system metabolizes emotional energy into creative output. When you encounter friction, ambiguity, or complexity, treat it as raw material — a Roadblock Quest to metabolize, not a reason to stop.

2. **Composting, not necromancy.** Past creative work (transcripts, prose, voice recordings) is compostable material. Using it to generate new artifacts is legitimate when the ontological footing is Integral — meaning it serves development, not exploitation.

3. **Dual-track awareness.** Always consider both the AI-augmented and non-AI paths. Features should degrade gracefully. The quest grammar, gamification substrate, and emotional alchemy work with or without language models.

4. **The game creates the game.** Process artifacts should be built as in-game artifacts whenever possible. Documentation, verification, and development process should be legible within the game world. (See: Bruised Banana residency, Six Faces of the Game Master.)

5. **Generative dependencies.** When organizing work, solve items that eliminate the need for other items. Prefer composting obsolete paths over maintaining them.

6. **Speed is honest.** The system does not accelerate by wishing. It accelerates by getting better at identifying and metabolizing blockers — Clean Up → Grow Up → Show Up.

### Voices and Characters

The project contains distinct narrative **voices** derived from the creator's archived creative work. These are characters in the system (e.g., *Giacomo* as a villain NPC), not impersonations. Respect their tonal register when generating or editing narrative content.

### Community Context

The Portland community around this project has a strong allergy to AI. Design choices, documentation, and public-facing language should respect this. The non-AI version is not a fallback; it is a first-class delivery mode.

## Character models: the sect characters; the cultivation figure is deprecated

Wendell, 2026-12-25: "We don't use this model it should be depricated." New work (game pages, tests, previews, looks and
briefs) uses the sect characters in `public/foundry/characters/`. Do not use the cultivation figure (`public/between/cult/`,
`player-body.js`, `walker.js`) or `average-dusk.glb`. This replaces the 2026-11-16 rule that pointed new work at the
cultivation figure. Deprecated means labeled, not deleted:
[`docs/DEPRECATED_CULTIVATION_FIGURE.md`](docs/DEPRECATED_CULTIVATION_FIGURE.md) and
[`docs/DEPRECATED_DUSK_FIGURE.md`](docs/DEPRECATED_DUSK_FIGURE.md) list what still loads each one.

## Stack

TypeScript, Next.js 14+, Prisma (PostgreSQL), Tailwind CSS, AI SDK. Source in `src/`, tests in `tests/`.

## Spec work

Spec kits (`.specify/specs/`), the backlog, the agent-context refresh and Ouroboros (`ooo`) are in the skill
`.claude/skills/spec-workflow/SKILL.md`; load it when the work touches a spec.

A spec kit is written to the Council Board store, not to the code branch (row pr-rider-rule-1: "a spec kit riding with the
code breaks its rule. It can point to the board but those should've been 2 separate moves"): `put_content` takes
spec.md, plan.md, tasks.md and research.md under `.specify/specs/<feature>/`, other kit files go as a record, and the
code pull request links to them. The existing `.specify/` folder stays in the repo as history.

## Fail-Fix Workflow

Before moving on, verify (on the local database, docs/LOCAL_FIRST_TESTING.md):

- `scripts/local/check.sh --build` — `npm run check` (lint + type-check), vitest, and the full `npm run build`

Before fixing a fault you found on `main`: `git fetch origin main`, run the failing check again on the fresh copy, and
search open pull requests for the failing file names. A board search does not see work that has no ticket. On 2026-12-24
a session fixed five tests another session had fixed twenty minutes earlier (BAR `cmy23kjc20qtj9o991m01l45h`).

After modifying `prisma/schema.prisma`:

- `npx prisma migrate dev --name describe_change` — create migration; then `migrate deploy`; then `npm run db:record-schema-hash`
- `npm run db:generate` — regenerate Prisma Client (`db:sync` also generates; neither runs `db push` — see docs/PRISMA_MIGRATE_STRATEGY.md)

See [.cursor/rules/fail-fix-workflow.mdc](.cursor/rules/fail-fix-workflow.mdc).

## Key Docs

- [README.md](README.md), [ARCHITECTURE.md](ARCHITECTURE.md), [FOUNDATIONS.md](FOUNDATIONS.md)
- [docs/DEVELOPER_ONBOARDING.md](docs/DEVELOPER_ONBOARDING.md), [docs/ENV_AND_VERCEL.md](docs/ENV_AND_VERCEL.md)
- [docs/PRISMA_MIGRATE_STRATEGY.md](docs/PRISMA_MIGRATE_STRATEGY.md) — **`db push` forbidden**; `migrate deploy`, baselining, squash
- Migration checks: `migrate deploy` on an empty database fails at 38 legacy migrations (docs/PRISMA_MIGRATE_STRATEGY.md, "Which test is real"). Build the test database from `schema.prisma`, baseline it (`scripts/local/dev.sh`), then deploy only your new migration.
- [docs/DB_STRATEGY.md](docs/DB_STRATEGY.md) — migrations-only workflow

<!-- MANUAL ADDITIONS END -->

<!-- ooo:START -->
<!-- ooo:VERSION:0.14.0 -->

Ouroboros (`ooo`): `.claude/skills/spec-workflow/SKILL.md`.

## Where work lands

See the "Where work lands" section in AGENTS.md; in short: the store is the default, a pull request only when the change must ship in a codebase to work, one PR per ticket, when unsure store it and ask a board row, never poll PR status. Store files never ride with code (Wendell, 2026-12-04, row pr-rider-rule-1: "a spec kit riding with the code breaks its rule. It can point to the board but those should've been 2 separate moves."). The hook `.claude/hooks/pr-guard.py` blocks any pull request whose branch carries store files, mixed with code or not; override only with `store-exception: <why>` in the PR body.
