# bars-engine Working Memory

## Agent playtest gate (2026-12-29)

- Before claiming to play or qualify a game flow, check out a fresh disposable `wa-test-<hex>@test.invalid` player with
  `checkout_test_player` from the Board owner's full-scope OAuth grant, or `POST /api/wa/test-accounts` with the WA
  Admin API credential in the intended environment. Keep the one-use sign-in URL and password private. Open
  the sign-in URL in the playtest browser, then read `GET /api/wa/test-accounts/checkout` in that same browser session.
  The returned `playerId` is the actor for this attempt. An admin, Council OAuth identity, agent Player row, or a
  guessed cookie is not a substitute for this checkout.
- Play on the live page, in the browser you already have (Wendell, 2026-12-31: "We don't do sandboxed we use the live pages").
  A page that stops at "Error creating WebGL context" is a broken page to fix, and not a reason to hand him the walk or to
  rent another machine. `docs/AGENT_PLAYER_PLAYTEST.md` ("When the page needs a graphics card") says how.
- Play from the scene as that actor. Ask the game for its current legal offers, make only an offered action with its
  current digest and required position, inventory and plot custody, and read the resulting native receipt and next
  state. A Council record, direct database edit, reducer fixture, server tool call or source inspection may repair or
  explain a broken game; none counts as a player's movement, grant, planting, fight, or harvest.
- Record the test account's `playerId`, environment, scene URL, offer/digest, action, response/receipt, and a
  timestamped screenshot at the observed boundary. Do not put the password, sign-in token or session cookie in the
  evidence. A loading/blank frame is an observation, not a stable failure until the scene reaches ready/error or a
  bounded timeout is recorded. Run `node scripts/check-player-playtest-evidence.mjs <attempt.json>` before saying a
  playtest qualified. If a step is unavailable, stop the play claim at that exact step and mark the blocker.
- Release the account through the owner-scoped `release_test_player` tool or test-account DELETE route after retaining evidence; if live references prevent
  deletion, record that result and leave the account for the bounded sweeper. Never delete a real player. See
  `docs/AGENT_PLAYER_PLAYTEST.md` for the checkout and release sequence.

## Production Backend Policy (Canonical)
- Production Python backend host is **Render**.
- Treat Railway as **legacy/rollback** only unless explicitly reactivated.
- For any backend runtime/deploy/env change, validate Render impact first.
- If a change mentions Railway config, mirror the same intent for Render (or document why not).

## Environment Bring-up (Current Canonical Flow, 2026-11-04)
- Local-first: a local Postgres and a local database for this workspace. Never the production database.
- Steps (docs/LOCAL_FIRST_TESTING.md):
  1. `scripts/local/dev.sh dev` (starts Postgres, builds and seeds this workspace's database, runs `next dev` on a
     free port and prints the URL)
  2. Test; take pictures with `scripts/local/dev.sh shot /path ...`
  3. `scripts/local/check.sh --build` before pushing
  4. `scripts/local/dev.sh stop`
- `npx vercel env pull` is no longer part of bring-up: it writes production's `DATABASE_URL`, which a dev server now
  refuses (override `BARS_ALLOW_REMOTE_DB=1` only for a deliberate, named exception).

## Publishing a Pull Request

A session may open a pull request without asking again when the branch is one it pushed itself in that session, the
branch is in this repo, and the pull request goes from that branch to `main`.

Nothing else is covered: a force-push, a merge, a branch deletion, a pull request into any branch other than `main`, a
repository setting, and a push to a branch the session did not create all wait for Wendell. Consent to publish a branch
is consent to publish that branch and no other. When a call meets every condition and the harness guard refuses it
anyway, retry once, then ask (Wendell, 2026-11-09: "it's going to be important for us to create PRs from this
environment").

## Pushing When `git push` Has No Credential

A cloud workspace can lack a git push credential. Push through the connected GitHub tools.

1. Rebase the branch on the current `main` locally and run the checks.
2. Commit through `GITHUB_COMMIT_MULTIPLE_FILES`, with `base_branch: main` when the branch is new. To replace a rebased branch you created, move its ref with `GITHUB_UPDATE_A_REFERENCE` and `force: true`.
3. Confirm the pull request head matches the new commit.

Keep temporary GitHub Actions workflows out of the push path. If the GitHub tools are unavailable, stop and say push access is missing.

## Verification Checkpoint
- Donation wizard route (port from `scripts/local/dev.sh status`):
  - `http://localhost:<port>/event/donate/wizard?ref=bruised-banana`
- Expected:
  - Wizard renders campaign context for Bruised Banana (run `scripts/local/dev.sh run -- npm run seed:bb-campaign` first on a fresh database).
  - Logged-out flow shows sign-in gate for Time/Space offer BAR creation.

## Operational Notes
- `scripts/local/dev.sh` finds or starts Postgres without Docker (Debian cluster, Homebrew/Postgres.app private cluster, then Docker).
- If `npm run smoke` output disagrees with `npm run diagnose:db`, prefer `diagnose:db` for factual DB source and connectivity.
- Keep migration discipline: use Prisma migrations (`migrate dev`/`migrate deploy`), never `db push` for shared/prod flows.
- The Council Board's MCP server is `POST /api/mcp` (`src/app/api/mcp/route.ts`): `post_rows`, `read_rows`, `put_picture`,
  `read_picture`, `list_pictures`, `post_board_docs`, `whoami`, and the pipeline door's `pipeline_status`, `pipeline_next`,
  `loop_checks`, `asset_brief`, `asset_verify`, `canon_lookup`, `ontology_profile`, `mechanic_eval` and `faces_lens`, and the
  library's quests and books read only (`list_books`, `book_quests`, `src/lib/mcp/book-quests.ts`; `book_manifest`, `book_read`, `src/lib/mcp/book-read.ts`) for agents with no shell, gated by `COUNCIL_MENU_TOKEN`. It writes through `sessionWrite`, and
  `src/lib/board/picture-store.ts` stores each picture once under its sha256, so the row rule and the picture gate stay the
  board's own (the council's `docs/mcp-board.md`). The door reads, it does not judge: `src/lib/board/pipeline.ts` reads
  the loop, the callsheet, the canon and a round's `judge.json` receipt, which `council/judge/run_loop.py` writes.

## Where work lands

Wendell, 2026-12-04: "SOME things really do need to be PRs to be useful (like If I'm making a link for the app that's customer facing) but a lot of it is internal work and agents not being smart around where changes and decisions should go."

- The store is the default. Decisions, positions, questions, looks, research, audits, plans, spec kits, callsheets, ledger and loop records, receipts and playable prototypes go to the Council Board store, not into a pull request.
- Open a pull request only when the change must ship in a codebase to work: product code that players or customers reach, scripts that sessions run from the repository, and instruction files agents read (CLAUDE.md, AGENTS.md, skills).
- One pull request per ticket.
- When unsure, put it in the store and ask the question as a board row. Never open a pull request to hold a decision.
- Do not poll pull request status or checks in a loop; every call spends the shared GitHub allowance.
- Store files never ride in a pull request with code. Wendell, 2026-12-04, row pr-rider-rule-1: "a spec kit riding with the code breaks its rule. It can point to the board but those should've been 2 separate moves." Spec kits, callsheets, ledger, loops, research and passes go to the store in their own move (a spec kit through put_content: spec.md, plan.md, tasks.md and research.md under .specify/specs/<feature>/, the rest of the kit as a record); the pull request body links to them. The committed hook `.claude/hooks/pr-guard.py` blocks any pull request whose branch carries store-type files, whether the branch is store-only or mixed with code; the only override is a line `store-exception: <why>` in the PR body, kept visible on the PR.
