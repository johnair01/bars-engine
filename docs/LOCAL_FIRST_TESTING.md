# Local-first testing

Since 2026-11-04 Vercel builds production only. A pushed branch gets **no preview**, so every change to bars-engine
is started, tested and shown from the session that made it, before it is pushed. This page is the procedure for every
Claude working environment: a cloud session, a parallel workspace or worktree, and Remote Control on Wendell's Mac.

The short version:

```bash
scripts/local/dev.sh dev                 # local Postgres + this workspace's database + next dev, prints the URL
scripts/local/check.sh --build           # lint, types, vitest, and the production build, all on the local database
AS=test-admin scripts/local/dev.sh shot /board/council /mastering-allyship   # pictures for Wendell
scripts/local/dev.sh stop
```

## 1. How the app runs

| Part | What it is | Locally |
| --- | --- | --- |
| App | Next.js 16 (`next dev --webpack`), TypeScript, Tailwind | `scripts/local/dev.sh dev` |
| Database | PostgreSQL through Prisma 5 (`DATABASE_URL`; Accelerate `prisma+postgres://` in production) | one local server, one database per workspace |
| Sign-in | a signed `bars_player_id` cookie naming a `Player` row (`src/lib/player-session.ts`, checked on every request by `src/proxy.ts`); email + password through `Account.passwordHash` | seeded `admin@admin.local` / `password`, player id `test-admin` |
| Board | `/board/council` and `/board` wrap pages pushed from six-faces-council into a private Vercel Blob store; saves go to Postgres through `/api/board/*` | pages read from a six-faces-council checkout (`BOARD_CONTENT_DIR`); saves go to the local database |
| Python backend | `backend/` (FastAPI, hosted on Render) for agent features | not started; features that need it degrade or show their error |
| AI | OpenAI / Anthropic / AI Gateway keys, optional | used only if a key is in your `.env.local`; costs money, touches no live data |
| Outbound services | Resend and Gmail (email), Vercel Blob (uploads, board content), GitHub (board dispatch), Gumroad webhook secret, the pickup routine | **blanked** by the script so nothing leaves the machine |

`npm run build` is `build:game`, `build:understood`, `build:ontology-game`, `build:calrunia`, the route validator, the
registry, then `scripts/build-with-env.ts`, which runs `prisma migrate deploy` when a `DATABASE_URL` is set and then
`next build`.

## 2. What could touch live data, and what stops it

| Risk | Before | Now |
| --- | --- | --- |
| `npx vercel env pull` writes production's `DATABASE_URL` into `.env.local`; `npm run dev` then reads and writes the live database | silent | `src/lib/db.ts` refuses a non-local database in a dev server (`src/lib/local-db-guard.ts`) |
| `npm run build` on a laptop or sandbox runs `prisma migrate deploy` against whatever `DATABASE_URL` says | silent | `scripts/build-with-env.ts` skips the migration outside Vercel when the database is not local, and says so |
| `tsx scripts/with-env.ts ...` let `.env.local` override everything | overrides | under `scripts/local/dev.sh` (`BARS_LOCAL=1`) the local values win |
| Blob tokens, email keys, GitHub and routine tokens in `.env.local` | live | blanked by `scripts/local/dev.sh` unless `BARS_KEEP_SECRETS=1` |
| `npm run db:reset` | already refuses a non-local host (`scripts/db-reset-guard.ts`) | unchanged |
| The board page links to `https://bars-engine.vercel.app/...` | its data calls are already rewritten to the local origin (`src/app/board/shim.ts`) | plain links in the page still open production when clicked; that is navigation, not a write |

To use a remote database on purpose, for one command: `BARS_ALLOW_REMOTE_DB=1`. Vercel itself is never affected
(`VERCEL=1` there). Never point local tests at production to "see real data"; seed what the test needs instead.

Scripts that are production tools by name (`prod:snapshot`, `db:prod-reset`, `diagnose:prod-db`, `verify:prod-db`,
`env:pull:production`) are not part of local testing. A session does not run them unless Wendell asks for that step.

## 3. The local environment, step by step

`scripts/local/dev.sh` (bash 3.2 and up, so it runs on macOS as shipped):

1. **Postgres server.** It reuses the first that answers: `LOCAL_PG_URL`; a server it started before on port 54329;
   `postgres:postgres@127.0.0.1:5432`. Otherwise it starts one: the Debian cluster that Claude cloud sessions ship
   (PostgreSQL 16, `pg_ctlcluster`), a private cluster in `~/.bars-engine/pg` on a Mac with Homebrew or Postgres.app
   (no root, no service), or a `postgres:16` Docker container. If none exists it says how to install one.
2. **One database per workspace.** The name comes from the checkout's folder and path
   (`bars_<folder>_<hash>`), so two worktrees or two sessions never share data.
3. **Schema.** A new database is built from `prisma/schema.prisma` (`prisma migrate diff --from-empty`) and the
   migration history is recorded as applied (`scripts/local/baseline.mjs`). The migration chain cannot build an empty
   database yet (legacy `db push` gaps, `docs/PRISMA_MIGRATE_STRATEGY.md` Path B). After that, every `up` runs
   `prisma migrate deploy`, so a branch's new migration is applied and tested the way production will apply it.
   The schema-only baseline cannot encode SQL trigger functions: before declaring the workspace ready, `up` verifies
   the canonical board-save head trigger and that every latest save resolves to its head. If missing or stale it
   replays the original idempotent board-doc-head migration on that disposable database and checks again. This
   repairs previously bootstrapped local databases as well as fresh ones; production migration history is untouched.
4. **Seed.** A new database gets `prisma/seed.ts`: roles, nations, archetypes, the `PUBLIC` invite and the admin
   player. `RESEED=1 scripts/local/dev.sh up` seeds again; `scripts/local/dev.sh reset-db` starts over. Feature
   seeds run inside the local environment: `scripts/local/dev.sh run -- npm run seed:bb-campaign`.
5. **Port.** Each workspace has its own default port between 3100 and 3899 (from its path). If that port is taken,
   by another session or anything else, the script moves up to the next free one. `PORT=3456` picks a start point.
6. **Environment.** The command's own environment carries the local `DATABASE_URL`, blank values for the outbound
   keys above, `NEXT_PUBLIC_APP_URL=http://localhost:<port>`, `BOARD_OWNER_PLAYER_ID=test-admin`, and
   `BOARD_CONTENT_DIR` when a six-faces-council checkout sits next to bars-engine (or `COUNCIL_DIR=` names it).
   Values set this way win over `.env` and `.env.local` in Next.js, Prisma and dotenv, so a pulled `.env.local`
   can stay on disk for its AI keys without steering the database.
7. **Server.** `dev` starts `next dev` in the background, waits until it answers, and prints the URL. State lives in
   `.local-dev/` (git-ignored): `url`, `port`, `dev.log`, `dev.pid`. `status` and `stop` read it. `dev --fg` runs in
   the foreground for a person at a terminal.

### Signing in

- In a browser: `/login` with `admin@admin.local` / `password`.
- For pictures: `AS=test-admin scripts/local/dev.sh shot ...` sets the cookie in the screenshot browser.
- For a whole session: `BARS_LOCAL_AS=test-admin scripts/local/dev.sh dev` makes every request that player
  (`DEV_PLAYER_ID`, development only). Leave it off to test signed-out flows.
- The Council Board answers only its owner; locally the owner is `test-admin`, so sign in as `test-admin` to open it.

## 4. Each environment

### Claude cloud session (claude.ai/code, project threads)

- Node 22, PostgreSQL 16 and Playwright's Chromium are installed; Docker's client is present but its daemon is not
  running. `scripts/local/dev.sh dev` starts the cluster itself (the container runs as root).
- **`localhost` is the container, not Wendell's computer.** A cloud session has no port forwarding to his browser, so
  he cannot open the URL it prints. The session tests the running app itself (Playwright, `curl`) and shows him
  pictures: section 5.
- Parallel threads each run in their own container, so ports and databases never collide there; the per-workspace
  port and database matter when several worktrees share one machine.
- The container is reclaimed when the session ends; the local database goes with it. Nothing to clean up.

### Parallel workspaces and worktrees on one machine

Each checkout gets its own database and its own default port automatically. `scripts/local/dev.sh status` in a
checkout says which. Two servers can run at once; a port that is taken moves the second up.

### Remote Control on Wendell's Mac

- The Remote Control session runs on his Mac, so **the printed `http://localhost:<port>` opens in his own browser**.
  The session tells him the URL in its reply.
- First run needs a Postgres: `brew install postgresql@16` (the script then makes a private cluster in
  `~/.bars-engine/pg`; no background service is installed). Postgres.app or Docker Desktop work too.
- Run from the bars-engine checkout on the Mac: `scripts/local/dev.sh dev`. To stop: `scripts/local/dev.sh stop`.
- Not yet verified on the Mac itself (2026-11-04): the first Remote Control session that runs it records the result
  here.

### Cowork folder access

Folder access (`device_bash`) runs in a Linux VM on his machine, not on macOS, and cannot open ports to his browser.
Use it to read or edit files, not to run the app.

## 5. Showing Wendell a change without a preview

He looks at a change in one of three ways, in this order:

1. **Pictures from the session (default for a cloud session).** With the server running:
   ```bash
   OUT=/mnt/project-files/looks/<strand>-<n> AS=test-admin scripts/local/dev.sh shot /the/page /another/page
   ```
   Each page is taken at phone width (390) and desktop width (1280), at 2x. `FULL=1` takes the whole page;
   `WAIT=4000` waits longer for 3D scenes; `WIDTHS=390` takes one width. The command prints each page's HTTP status
   and any page errors, and exits non-zero if a page failed, so a broken page is caught before he sees it. Read the
   pictures yourself first (check-before-he-sees-it). Then attach them to the thread reply, or carry them into a look
   row the usual way (six-faces-council `docs/stills-round.md`, `docs/merging.md` "A look row is checked"): a look's
   Open it shows its stills through `/board/look`, which needs no preview.
   **An asset meets its reference three times before he sees it** (Wendell, 2027-01-01: "we check three times before it
   gets in front of me"). The board refuses a look about an asset without its reference and three rounds
   (`src/lib/board/three-rounds.ts`). One tool makes them:
   ```bash
   python3 scripts/looks/rounds.py start DIR --reference concept.png --now build.png
   python3 scripts/looks/rounds.py round DIR --changed "the light sits on the person" --now build-2.png   # three or more
   python3 scripts/looks/rounds.py close DIR    # the row's fields, and the pictures to store first
   ```
   It sets every version beside the reference with no numbers and no marks, because he judges with his own eyes. A change
   that moves away from the reference is put back and does not count. A look says what it is `about`: `asset`, `reference`
   (he picks what to build toward), or `words` or `play` with `why_no_reference`. A picture sent straight into a chat goes
   as the last sheet, or through `rounds.py stamp`, which marks it NOT CHECKED. His private drawings use `close --private`.
2. **The app on his Mac (Remote Control).** When he wants to click through it himself, a Remote Control session
   starts the branch on his Mac and replies with the `http://localhost:<port>` URL.
3. **Production, after the daily deploy.** Once the change ships (section 7) it is on bars-engine.vercel.app.

A look or board card must not carry a Vercel preview link any more: none will be built.

## 6. Before you push

```bash
scripts/local/check.sh            # npm run check (Prisma generate, verifiers, the look and registry checks, eslint, tsc), the look frame check, then vitest
scripts/local/check.sh --build    # the same, then npm run build on the local database
```

How the check is timed (measured 2026-11-25, cloud container, 4 cores; Wendell asked for a faster check): `check.sh` runs the
four quick parts of `npm run check` in order, then eslint, tsc and vitest at the same time, then the look frame, the copy
scans and, with `--build`, the production build. It takes about 400s one step after another and about 235s now. eslint keeps
its cache in `.local-dev/eslintcache` (113s cold, 1s unchanged) and tsc is incremental through `tsconfig.tsbuildinfo` (66s
cold, 8s warm), so a workspace that keeps its files and runs the check again takes about 50s without `--build`. Do not
delete `.local-dev/` or `tsconfig.tsbuildinfo` between runs. The build step drops `--use-openssl-ca` from `NODE_OPTIONS`,
because cloud containers set it and next's build workers reject it. The gate is unchanged: the same commands run, and
`next build` still does its own type pass. Per-step numbers: council `/mnt/project-files/build-check-timing/timings.md`.

Docs-only changes skip all of this (Wendell, 2026-11-25: "docs only commits should skip it"). `scripts/local/skip-class.sh` names the
class: `docs/`, `.specify/`, `specs/`, `issues/`, `reports/`, `strand-results/`, `FEATURE_REQUESTS/`, `art/`, `.claude/`, `.agents/`
and notes at the repo root (`*.md`, `*.txt`). When every changed file is in it, the pre-commit hook skips `npm run precommit:check`,
`check.sh` runs only the copy and voice scans, and `scripts/vercel-ignore.sh` (set as `ignoreCommand` in `vercel.json`) skips the
production build for a merge that changed nothing else. Any file outside the class runs everything; `FORCE_CHECK=1` runs the checks
anyway. `public/` is deliberately outside the class: a file there reaches production only through a build, so skipping would drop it.
Assets that arrive through the API or the content store need no build and no commit; the Blob and Hugging Face route in the council repo
already does that.

The look frame check (`npm run check:look:frame`, board row `bld-gate-home-2`, answered "a headless browser shot
compared against the dataset") renders one still of the Between's hearth in headless chromium, then compares the ramp
the shader carries and every point light in the scene to `public/between/look-data.js`, failing on drift past the
tolerance in the script's header. The still lands in `.local-dev/look/hearth.png`, so a change to the room can be
looked at rather than described. It reads three from `node_modules`, where `npm ci` puts the devDependency that matches the importmap's version, so it
needs no network; only a machine with no chromium reports that step `skipped`, and the rest still run.

`check.sh` runs it with `--post`, so each render replaces the still on the newest unanswered row of the look list
`between-hearth-frame`, and the picture on `/board/look` is never older than the last push. A machine with no
`COUNCIL_MENU_TOKEN` says so and leaves the row alone. So does a look you have already answered: once a row carries his
answer, the next render needs a fresh row in that list rather than overwriting the record of what he saw. `npm run check` does not run it, so CI stays free of a browser.

The Vercel preview build used to be the build check for merging. **`scripts/local/check.sh --build` passing is
that check now.** A pull request's "How I checked it" names the command and its result, the pages it opened, and the
pictures it took. Also run the narrow `npm run test:<area>` scripts for what you changed, through
`scripts/local/dev.sh run --` when they need the database.

Failures that already exist on main are not yours to fix in an unrelated change. As of 2026-11-12 `npm run test:vitest`
passes every suite here, so a failure belongs to the branch until you show it on main. The two that used to fail pass
today: `vitest-include-registration` and `land-place`.

A new vitest file needs no registration. `vitest.config.ts` finds every test file that imports vitest, so do not add
paths to it. If it conflicts when you merge `main`, take `main`'s copy whole. The hand-kept list it replaced was one of the
two files most pull requests conflicted on (2026-12-26).

`public/registry.json` is generated, not committed: `npm run build` runs `npm run build:registry` before `next build`,
and `scripts/local/dev.sh dev` runs it before `next dev`. It records each route's line number, so while it was committed
almost every pull request that touched a route conflicted with `main` on it (2026-12-18). `npm run check:registry` builds
it in memory and fails when it cannot be built, finds no routes, or is committed again (a merge put it back on
2026-12-19). If a merge reports it as changed here and deleted on `main`, run `git rm --cached public/registry.json`.

A tree that has drifted from the lock is named before any step runs. `node_modules` can hold versions
`package-lock.json` does not pin, and then eslint and tsc report the tree's faults as the branch's. On 2026-11-12 six
`Cannot access refs during render` errors came from `eslint-plugin-react-hooks` 7.1.1 while the lock pins 7.0.1, and
`npm ci` removed them with no code change. `scripts/local/lock-drift.mjs` prints each drifted package, and `check.sh`
says so at the top and again when a step fails, so a phantom lint failure cannot cost a round.

Vercel runs Node 24; the cloud sandbox has Node 22. A difference between them is rare; if a build passes locally and
fails on Vercel, that is the first thing to check.

### No PostgreSQL in this session

A lane name says nothing about the session in front of you, so a check that needs a database is filed as an obligation and
goes to a lane that has proved it can run it. File it with `post_ticket`: the exact commit, the recipe and the checks sit
in a `qualification` block in the brief. The recipes and their digests are `QUALIFICATION_RECIPES` in
`scripts/box/capability-routing.mjs`; the shape is the contract beside it. A command of your own is refused.

````
```qualification
{"origin": {"campaign_ref": "record:<campaign>", "ticket_ref": "ticket:<the ticket that asked>", "goal_ref": "goal:<its goal>",
  "native_offer_ref": "next_move:<that ticket>#root#<the move next_move named>"},
 "operation": "postgres/verify@1", "recipe": "postgres/local-build@1", "recipe_digest": "<its digest>",
 "target": {"kind": "git", "repo": "johnair01/bars-engine", "revision": "<40 hex>", "tree": "<40 hex>", "schema_baseline": "prisma/schema.prisma"},
 "phase": "integration_tree", "privacy": "public_fixture", "isolation": "disposable_db", "checks": [{"check_id": "check.sh", "min_assertions": 1}]}
```
````

A lane may take it when four things hold, asked at filing, at each claim, and when a hold lifts, a ticket is steered or a
failure is retried. When none does, the ticket rests held and its result names what is missing.

1. The steward granted the lane the recipe: `QUALIFICATION_GRANTS` on the server, `claude=postgres/local-build@1`, with
   `+private` for a lane that may hold a private fixture. Unset, no lane is granted. Taking a pair out revokes it.
2. A chat in that lane ran the recipe on a disposable local database in the last six hours, under its own claim, and put
   the probe on its receipt: `work_advance` with `evidence.qualificationProbe` = `{recipe, recipe_digest, isolation,
   environment, db: {host, name}, revision, tree, commands: [{command, exit}]}`. A host that is not this machine is refused.
3. Another chat read the evidence and said so under its own claim: `evidence.qualificationVerdict` = `{receipt, payload,
   verified, evidence_ref}`, where `payload` is the SHA-256 of the probe as canonical JSON. A later `verified: false` takes it back.
4. The lane's lamp is lit.

The worker puts its result on its receipt as `evidence.qualification` (an `ExecutionReceipt`), and another chat gives a
verdict on that, with the receipt's key as `payload`. The queue's own pass then writes the result once to
`basis.qualificationReturns` on the ticket that asked, with the move the engine names next. It changes no state, attempt or hold there.

### The look check

`scripts/local/look-check.mjs` renders the Between's hollow headless (chromium with software WebGL, three.js from the CDN) at
a fixed camera and size, then compares two things with `scripts/local/look/baseline.json`: the look dataset
(`public/between/look-data.js`: ramp, palette and light budget, naming the entry that moved) and the frame's luminance at the
10th, 40th, 70th and 95th percentiles (the ramp is the only part held against the frame; the palette and light budget are
held as data). `check.sh` runs it as the `look` step only when the branch touches `public/between/`, `public/calrunia/` or
`scripts/local/look`, which keeps other lanes' push loops unchanged (`LOOK_CHECK=1` forces it, `LOOK_CHECK=0` skips it).
It skips, saying why, when Playwright, chromium or the CDN is unavailable. When a round moves the look on purpose, refresh
`look-data.js` from the council's `look.json`, run `node scripts/local/look-check.mjs --update`, and cite the new look hash
(`LOOK_HASH`) in the pull request. Spec: six-faces-council `.specify/specs/between-look-data`.

## 7. Shipping: a queue of five

Production behaviour is unchanged: **every push to `main` builds production.** So the number of merges to `main` is
the number of production builds. To keep that number low, merges are batched:

1. A thread finishes its pull request with `scripts/local/check.sh --build` green and its looks answered, marks it
   ready for review, and labels it `ship-next`. It does not merge it.
2. The queue ships when **five** pull requests are ready, mergeable and aligned (Wendell, 2026-12-24; this replaces the
   once-a-day ship). `python3 scripts/ship-queue.py` says which count. Aligned means the description names a ticket that
   serves a goal, and the six faces have read the batch (board `ship-align-1`, answer B). The queue is also due when a
   pull request that counts has waited **48 hours**. One that has not counted for 48 hours gets a fix ticket and loses the
   label.
   - **Who reads it.** The thread that labels a pull request runs `python3 scripts/ship-queue.py --join`. When the queue is
     due this files one ticket, `Read ship batch <n>`, and prints the `work_begin` line. The claim on that ticket is the
     claim on the batch, so a second thread is refused. The thread that holds it convenes the six faces without being asked.
   - **What is read.** The list is fixed when the read starts: the `batch` line the script prints, each pull request at its
     commit. A later arrival waits for the next batch. The pass is stored as `records/ship-batch-read-<n>` with that `batch`.
   - **What he is asked.** Row `ship-batch-<n>`, with the same `batch`. The board refuses it without a matching read, and
     refuses to change it once he has answered. It names the batch ticket as `carrier`, and the board refuses it without
     one: his answer wakes that ticket with what he chose on it and files no second ticket. The chat that claims it ships.
   - **When the ticket closes.** The reader releases it, then holds it: `steer_ticket` with lane `hold` and
     `waitsOn: ["row:ship-batch-<n>"]`. A release alone leaves it ready, and another thread would read the batch again. It
     closes when the batch has shipped, or when he says not yet and what he held back has lost its label. The next number
     opens then, not before.
   - **No council key.** Cloud chats do not hold `COUNCIL_MENU_TOKEN`. The same command then asks GitHub to run the count with
     its own sign-in and prints that answer, in about a minute. Follow it as if the script had counted here. If GitHub cannot
     count either, ask the `whats_next` tool.
   - **The net.** `ship-queue-call.yml` starts a count when a pull request gets `ship-next`, leaves draft with it on, or turns
     green with it on, so no chat has to be running. The `steward-queue` workflow also counts on a schedule; GitHub runs it
     late, hours apart. GitHub signs these runs, so they need no secret. When the board cannot be read the count is
     `UNKNOWN` and the run fails, so a blind count never passes for an empty queue.
   On his yes, one shipping session
   (Sonnet) takes those pull requests, oldest first, and merges them
   into a branch `ship/<YYYY-MM-DD>` cut from `main`. Branch builds are off, so this costs nothing on Vercel. A pull
   request that conflicts or breaks the batch is left out, keeps its label, and its thread is told why. So is one whose
   head is no longer the commit in `batch`: the six faces did not read it.
   Before including a pull request it runs `python3 board/answered.py --repo johnair01/bars-engine --pr N` in the council
   repo (without `--repo`, the number is read as a council PR and matches unrelated board rows).
3. The shipping session runs `scripts/local/check.sh --build` on `ship/<date>` and takes pictures of the day's
   changed pages.
4. It merges `ship/<date>` into `main` in one merge commit: **one production build** for the day. Each included pull
   request then shows as merged on GitHub, because its commits are in `main`.
5. It checks bars-engine.vercel.app once the deployment is ready (the Vercel MCP or `get_deployment`), and posts a
   one-line ship note with the list. If production is broken, Vercel's Instant Rollback to the previous production
   deployment is the fix while the cause is found.

A ticket is done only when its pull request merged. A thread that has queued one releases its ticket with hold and the
reason `waiting on merge: <pull request>`; after step 4 the shipping session runs `close_ticket` on the batch ticket and on each ticket held
that way for the pull requests it merged (Wendell, 2026-12-24; `src/lib/work/merged-gate.ts`).

Urgent fixes (production is down, a payment or sign-in is broken) merge straight to `main` as before.

Wendell ruled this on 2026-11-04 (board `lf-daily-ship`, answer A). It replaces threads merging their own pull
requests in bars-engine. A manual merge to `main` stays for urgent fixes only. The council repo's `docs/merging.md`
("bars-engine ships once a day") holds the same rule.

Create the label once: `ship-next` (colour `0e8a16`, "Ready: merges in the next daily ship").

A shared `staging` branch with its own Vercel environment can be added later without changing any of this: the
shipping session would merge `ship/<date>` into `staging` first, look, then into `main`.

### When a change needs Vercel's hosted environment

Some things only show on Vercel: edge or middleware behaviour, `vercel.json` crons, Blob or other Vercel storage,
environment variables that exist only there, domain or header behaviour. Such a change is flagged in its pull request
("needs hosted check: <why>"), and the options are:

1. **Ship it in the daily batch and check production right after**, with Instant Rollback ready. Best when the change
   is small and reversible.
2. **One manual preview**, on Wendell's say-so for that pull request: `npx vercel deploy` from the branch (or the
   Vercel MCP `create_deployment`). It is a pre-production deployment, kept one week. Never routine.
3. **The staging branch**, once it exists.
