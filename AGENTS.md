# bars-engine Working Memory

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
