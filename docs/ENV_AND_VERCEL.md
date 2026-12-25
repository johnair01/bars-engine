# Environment Variables and Vercel

The app uses **Vercel** as the single source of truth for secrets (e.g. `DATABASE_URL`, `OPENAI_API_KEY`). Local development should pull from Vercel when possible so env stays in sync and no secrets live in the repo.

## If you have Vercel project access (preferred)

1. **Install Vercel CLI**  
   `npm i -g vercel` or use `npx vercel` when running commands.

2. **Link the project once**  
   In the repo root: `vercel link`  
   Follow the prompts to select the correct team and project if needed.

3. **Pull env into a local file**  
   `vercel env pull .env.local`  
   This creates or overwrites `.env.local` with the project’s environment variables (including `DATABASE_URL`). No copy-paste of URLs; no secrets in the repo; same vars as Production/Preview.

4. **Stay in sync**  
   When env vars are added or changed in the Vercel dashboard, run `vercel env pull .env.local` again.  
   You can also use the npm script: `npm run env:pull`.

Next.js loads `.env.local` automatically. Then run `npm run dev` as usual.

## If you don’t have Vercel access

1. Copy the template: `cp .env.example .env`
2. Get `DATABASE_URL` (and any other required vars) from your team lead or your team’s password manager.
3. Put the values into `.env`. Do not commit `.env`.

## Vercel dashboard

- **Where**: [Vercel Dashboard](https://vercel.com/dashboard) → your project → **Settings** → **Environment Variables**.
- **What to set**: At minimum, `DATABASE_URL` (PostgreSQL connection string) and `OPENAI_API_KEY` if you use AI features. For BAR photo uploads and book PDFs: `BLOB_READ_WRITE_TOKEN` (from Vercel Blob store — create in Dashboard → Storage). Without it, the BAR photo upload route (`/api/assets/upload`) returns a 503 that names the token. Only the deprecated server actions in `src/actions/assets.ts` fall back to the local filesystem, which fails on Vercel. FUNCTION_PAYLOAD_TOO_LARGE comes from sending files through a server action, which is a separate cause. Set them for the environments you use (Production, Preview, and optionally Development if you use a separate dev database).

### Cert & site-signal feedback (CFB)

The same **`BLOB_READ_WRITE_TOKEN`** enables a **private** mirror of cert / site-signal / Share Your Signal JSON lines at **`cert-feedback/events/YYYY-MM-DD/{uuid}.json`** (see [.specify/specs/cert-feedback-blob-persistence/spec.md](../.specify/specs/cert-feedback-blob-persistence/spec.md)). **Postgres `BacklogItem` remains canonical** for queries; Blob is for durable file export when the serverless filesystem cannot host `.feedback/`. **Without** the token, local dev still appends to **`.feedback/cert_feedback.jsonl`**.

**Triage export:** `npm run feedback:export-blob` — writes **`.feedback/cert_feedback.imported.jsonl`** (override with `--out=...`). Requires the token in env.
- **Optional API keys (Custom GPT / scripts):** `BOOKS_CONTEXT_API_KEY` — protects `/api/admin/books` (see [BOOKS_CONTEXT_API.md](BOOKS_CONTEXT_API.md)). **`BARS_API_KEY`** — protects BAR Forge routes (`/api/match-bar-to-quests`, `/api/bar-registry`); see [BAR_FORGE_API.md](BAR_FORGE_API.md).
- **Sync**: Production and Preview deployments use these values. Local dev uses whatever you pulled with `vercel env pull .env.local` or put in `.env`.
- **Env scope**: Vercel lets you set different values per environment — **Production**, **Preview**, and **Development**. Each can have a different `DATABASE_URL`. If prod and local use different URLs, they hit different databases.

No secrets or real URLs belong in the repo; only this doc and `.env.example` (with placeholders).

### Book launch paywall (BLP)

Gates the `/handbook` reader behind a Gumroad purchase (see [.specify/specs/book-launch-paywall/spec.md](../.specify/specs/book-launch-paywall/spec.md)).

| Var | Phase | Purpose |
|-----|-------|---------|
| `GUMROAD_PRODUCT_ID` | 1 | Gumroad product id used to verify license keys (`v2/licenses/verify`). |
| `GUMROAD_PRODUCT_URL` | 1 | Public Gumroad product URL the "Buy on Gumroad" CTA links to. |
| `GUMROAD_MAX_USES` | 1 | Max redemptions per license key before it's rejected (default `3`). |
| `GUMROAD_VERIFY_MODE` | 1 | `live` (default) hits Gumroad; `mock` accepts `TEST-…` keys / rejects `REFUND-…` for tests + the verification quest + local dev. |
| `BOOK_FILE_BLOB_KEY` | 2 | Blob key/URL of the generated book file streamed by `/api/handbook/download` (produced by the PDF/EPUB pipeline, `1.80 DPX`). |
| `GUMROAD_ACCESS_TOKEN` | 3 | Gumroad API token for the sale/refund webhook + admin sync. |
| `GUMROAD_WEBHOOK_SECRET` | 3 | Shared secret guarding `POST /api/gumroad/webhook`. |
| `DECK_PENDING_SECRET` | 1 | HMAC secret signing the logged-out "Send to BARS" pending-intent cookie (`bars_deck_pending`). **Required in production** (the action throws if unset); a fixed dev constant is used in non-production so local capture-then-signup works without setup. |

The Prologue (`front-of-book`) is always free — no entitlement required — so the marketing funnel works without any of these set. Verification keys never reach the client; verification is server-only.

---

## Production deploy checklist

Before merging schema changes or deploying to production:

| Check | Action |
|-------|--------|
| **DATABASE_URL** | Set for **Production** scope in Vercel Dashboard → Settings → Environment Variables. |
| **Migration file** | Every schema change must have a migration file. Run `npx prisma migrate dev --name describe_change` before commit. **`prisma db push` is forbidden** (see [PRISMA_MIGRATE_STRATEGY.md](PRISMA_MIGRATE_STRATEGY.md)). |
| **Migrate deploy** | Run **`npm run db:migrate:deploy`** — it loads `.env`/`.env.local`, picks the **direct** Postgres URL (rejecting the Accelerate `prisma+postgres://` URL that `vercel env pull` provides, which can't migrate), exports it as `DATABASE_URL`, runs `prisma migrate deploy`, and records the schema hash. (Equivalent manual form: `DATABASE_URL="<direct-prod-url>" npx prisma migrate deploy`.) `npm run db:migrate:status` does the same for a read-only status check. |
| **Diagnose first** | If prod login fails, run `DATABASE_URL="<prod>" npm run diagnose:prod-db` before applying fixes. |

**Build behavior**:

- **Production** (`VERCEL_ENV=production`): When `DATABASE_URL` (or `POSTGRES_PRISMA_URL`) is set, the build runs `prisma migrate deploy` first, then `next build`. If migrate fails, the build fails — no silent fallback. This prevents deploying an app with schema mismatch (500 errors, login failures).
- **Preview / PR** (`VERCEL_ENV=preview`): By default the build **skips** `prisma migrate deploy` and runs `prisma generate` then `next build`, so PR builds do not require a reachable database during the build step (avoids **P1001** when Preview cannot reach `db.prisma.io` or your DB). Migrations still apply when you merge and **Production** deploys. To run migrate on Preview (e.g. dedicated staging DB that is reachable from Vercel’s build network), set **`VERCEL_RUN_MIGRATE_ON_PREVIEW=1`** for Preview. To force-skip migrate on any environment (e.g. debugging), set **`SKIP_PRISMA_MIGRATE_DEPLOY=1`**.

---

## Production vs local: which database?

If production cannot log in or sign up while local dev has data, production and local are likely using **different databases**.

- **Local**: Uses `.env.local` (from `vercel env pull`) or `.env`. Run `grep DATABASE_URL .env.local` to see what local uses.
- **Production**: Uses env vars from Vercel Dashboard → Settings → Environment Variables, scoped to **Production**.
- **To compare**: Check the host in each URL (without logging the full secret). If they differ, prod and local hit different DBs. Production DB may be empty or never seeded.

---

## Troubleshooting

### P1001: Can't reach database (Vercel Preview build)

If the build log shows `Can't reach database server at ...` and **`prisma migrate deploy failed`** during a **Preview** deployment, the build was likely trying to connect before this repo’s default (Preview skips migrate). After pulling the latest `main`, Preview should skip migrate and compile without needing DB access at build time.

If you still see migrate running on Preview, confirm **`VERCEL_ENV`** is `preview` in that deployment, or set **`SKIP_PRISMA_MIGRATE_DEPLOY=1`** for Preview. If you intentionally need migrate on Preview, fix **`DATABASE_URL`** / network (firewall, Prisma Postgres allowlist) so the build can reach the server, and set **`VERCEL_RUN_MIGRATE_ON_PREVIEW=1`**.

### DB connection diagnostic (observe before act)

When the app shows wrong data, "table does not exist," or you're unsure which database you're using, run `npm run diagnose:db` first. It reports:
- Which env var the app uses (PRISMA_DATABASE_URL, DATABASE_URL, etc.)
- Database identity (host / database name) so you can compare to what you expect
- Whether `players` and `app_config` exist and their row counts
- How to switch to a different database (unset higher-priority vars)

**Development vs production:** In development (`npm run dev`), the app prefers `DATABASE_URL` (direct) over `PRISMA_DATABASE_URL` (Accelerate), so local dev uses the direct connection even when `vercel env pull` has both set. Production keeps Accelerate-first.

No speculation. Facts only. Compare the output to what you expect, then decide what to fix.

**Connection forensics:** To see which env vars are set and what the app would use (without connecting), run `npm run diagnose:connection`. Useful when debugging "how were things connecting before?" See `docs/DATA_RECOVERY_AND_CONNECTION_FORENSICS.md` for recovery and forensics steps.

### DATABASE_URL

If `DATABASE_URL` errors appear in build or Prisma commands (e.g. `npm run build`), ensure you've run `npm run env:pull` (or have `.env` with `DATABASE_URL`). The app loads `.env.local` first; all scripts now do the same.

**Build without DATABASE_URL**: `npm run build` works even when `DATABASE_URL` is not set. In that case, it skips `prisma migrate deploy` and runs `prisma generate && next build`, so you can verify the app compiles and type-checks without a database. For a full build (including migrations), set `DATABASE_URL` via `npm run env:pull` or add it to `.env.local`.

**Vercel Preview with DATABASE_URL**: Even when Preview has `DATABASE_URL` set, the build script skips `prisma migrate deploy` by default (see **Build behavior** above). Production deploys still run migrate.

### OPENAI_API_KEY / "Incorrect API key provided"

AI features (Book analysis, I Ching quest generation) require `OPENAI_API_KEY`. If you see "Incorrect API key provided" or "OPENAI_API_KEY is not set":

1. **Local**: Add `OPENAI_API_KEY=sk-...` to `.env.local` (or `.env`). Get the key from [OpenAI API keys](https://platform.openai.com/account/api-keys).
2. **Vercel**: Add `OPENAI_API_KEY` in Vercel Dashboard → Settings → Environment Variables. Set for Production, Preview, and Development as needed. Redeploy after adding.
3. **Verify**: Run `npm run smoke` — it checks for `OPENAI_API_KEY` presence.
4. **Key format**: Valid keys start with `sk-` or `sk-proj-`. If rotated or expired, create a new key and update env.

### RESEND_API_KEY / EMAIL_FROM (transactional email)

Outbound email (Chapter One delivery, `/awaken` RSVP confirmations) sends via
[Resend](https://resend.com) behind the single service at `src/lib/email`.

| Variable | Required | Meaning |
|----------|----------|---------|
| `RESEND_API_KEY` | yes (to send) | Secret key from the Resend dashboard → API Keys. |
| `EMAIL_FROM` | yes (to send) | Verified sender on your authenticated domain, e.g. `Wendell · Mastering Allyship <hello@send.masteringallyship.com>`. |
| `EMAIL_REPLY_TO` | optional | A human inbox so replies reach a person, e.g. `wendell@masteringallyship.com`. |

1. **Local**: add the three to `.env.local`.
2. **Vercel**: Dashboard → Settings → Environment Variables (Production + Preview). Redeploy after adding.
3. **Graceful degradation**: when `RESEND_API_KEY`/`EMAIL_FROM` are unset, sends are **logged and skipped** rather than throwing — the funnel still saves the lead, it just can't deliver yet.
4. **Deliverability is gated on DNS**: `EMAIL_FROM`'s domain must be verified in Resend with **SPF, DKIM, and DMARC** records, or mail lands in spam. See Resend → Domains for the exact records.

### NEXT_PUBLIC_GUMROAD_IGNITING_JOY_URL (the other book)

`/igniting-joy` buys through Gumroad like every other offer. Absent, the page
renders a "write to me and I will send the direct link" state rather than a dead
button — the same convention `src/lib/launch/offers.ts` uses.

**Verify the slug by clicking through from Gumroad rather than copying it from
the repo.** The only URL for this book anywhere in the codebase lives in a Twine
source file and reads `.../l/IgnnitingJoy`, with a doubled N. That is either the
real slug or a typo, and nothing here can tell you which.

### NEXT_PUBLIC_PATREON_URL (the build log)

`/build-log` is the build-in-public surface. Absent, the page offers to send the
link rather than rendering a dead button.

**Setting this is not what launches it.** The page enforces the handoff's
condition itself — one post a week minimum — by reading `BUILD_LOG_POSTS` in
`src/lib/build-log/posts.ts` and computing the days since the newest entry:

| state | what renders |
|-------|--------------|
| no posts | "It has not started yet", and **no subscribe button at all** |
| last post ≤ 10 days | the log, the cadence, and the join button |
| last post > 10 days | "The cadence lapsed", how long it has been, and **the button is withheld** |

So the way to launch it is to write a post and add it to the list. The way to
keep it launched is to keep writing them. `npm run test:build-log` covers all
three states, including four months of silence.

### The mailing list (Resend Contacts)

Kit was chosen in the 2026-08-10 handoff and left switched off. The ratified
decision in `MAILING_LIST_SIX_FACES.md` moved the list to **Resend Contacts**,
on the same account and key as transactional email. `KIT_API_KEY` is retired.

**Postgres is the list of record.** Every form saves its row first. The client
at `src/lib/esp/resend-list.ts` copies an address into Resend afterward. It
returns errors as values, and it skips quietly when `RESEND_API_KEY` /
`EMAIL_FROM` are unset.

**Only four pages put anyone on the list.** The plan allows three segments, so
the lists share one segment, `mailing list`, and each promise is a topic created
with opt-out as its default. The terms live in `src/lib/esp/list-contract.ts`:

| List | Page | Lives in Resend as | What may be sent |
|---|---|---|---|
| character sheet | `/mastering-allyship/sheet` | a contact in no segment and no topic | the quarterly reminder only, sent by the cron below |
| succession | `/succession` | `mailing list` segment, topic `succession` | a Broadcast when there is something real to say |
| nonprofit | `/nonprofit` | `mailing list` segment, topic `nonprofit founding circle` | a Broadcast when the founding circle meets |
| introductions | `/introductions` | `mailing list` segment, topic `introductions` | Broadcasts about the tour, to people who ticked the box |

Chapter One, the Superpower quiz and the Myths Read put nobody on a list. Their
pages promise one email or a saved read.

**Unsubscribe lives in one place:** the Resend contact's `unsubscribed` flag.
Broadcasts add Resend's own unsubscribe link and honor the flag. The quarterly
reminder checks it before each send and links to `/unsubscribe`. A new signup
from an address that unsubscribed stays unsubscribed.

| Variable | Required | Meaning |
|----------|----------|---------|
| `RESEND_API_KEY`, `EMAIL_FROM` | yes | Same as transactional email, above. |
| `EMAIL_POSTAL_ADDRESS` | yes, for the reminder | The postal address list mail must carry. The quarterly job refuses to send without it. |
| `CRON_SECRET` | yes, for the reminder | See **Cron Jobs** below. Without it the reminder route refuses every caller. |

**Sending a Broadcast.** Resend dashboard → Broadcasts → segment `mailing list`,
then scope it to one topic from the table. A Broadcast sent to the segment with
no topic reaches every update list at once. Keep the unsubscribe footer Resend
offers; with topics, its preferences page lets a reader leave one list and keep
another. Character-sheet readers sit outside the segment, so no Broadcast
reaches them.

**Backfilling people who signed up before the switch.** Run once after deploy:

```bash
npx tsx scripts/backfill-list-segments.ts          # dry run, counts only
npx tsx scripts/backfill-list-segments.ts --apply  # writes to Resend
```

It reads Postgres and writes only to Resend, printing each failure with its
reason. It leaves introductions out, because ticks under the old label agreed to
a reply about one lead. With `--apply` it first lists every segment in the
account, which names the one nobody here made. Then it removes the segments the
first run made on 2026-09-15, matching name and date together. Each contact records the topics it has joined in `list_topics_joined`,
so a repeat run leaves a reader's own opt-out alone.

**Free-tier limits** (checked 2026-09-15): marketing contacts are free up to
1,000, and over that Broadcasts return 403 until the $40/mo tier. Transactional
sends, which the quarterly reminder uses because it carries an attachment, are
free up to 100 a day. The cron runs three days in a row, so a list over 100
finishes on the second or third day.

**Who may enter a sequence** is still decided in `list-contract.ts`, covered by
`npm run test:list-contract`. Sequences are paused today. When one exists, two
rules hold: Kickstarter backers stay out of it, and a retake leaves an existing
subscriber where they are.

### STRAND_CREATOR_PLAYER_ID (FastAPI / bars-agents)

Strand and MCP-generated BARs attach to a **dedicated agent `Player`**, not an arbitrary first user.

| Variable | Where | Meaning |
|----------|--------|---------|
| `STRAND_CREATOR_PLAYER_ID` | **Backend** `.env` / `.env.local` (loaded by `backend/app/config.py`) | Optional. If set, must equal an existing `players.id`; strand uses it as `creatorId` for new BARs. |

If **unset**, the backend looks up a player with `creatorType = agent` and name **`BARS Strand Agent`**. Seed that row with:

`npm run seed:strand-agent`

(or `npx tsx scripts/with-env.ts "npx tsx scripts/seed-strand-agent-player.ts"`).

After seeding, you may pin the id: `STRAND_CREATOR_PLAYER_ID=bars-strand-agent` (default stable id from the seed script).

### Vault inventory caps (optional)

Per [.specify/specs/vault-page-experience/spec.md](../.specify/specs/vault-page-experience/spec.md) **Phase B**, creation of private draft BARs and unplaced personal quests can be limited:

| Variable | Default | Meaning |
|----------|---------|---------|
| `VAULT_MAX_PRIVATE_DRAFTS` | `100` | Max active **private, unclaimed, non-invite** non-quest BARs per player (same filter as Vault “drafts” + charge captures). Set to `0` or a negative number to **disable** the cap. |
| `VAULT_MAX_UNPLACED_QUESTS` | `50` | Max **unplaced** personal quests (BAR/321-sourced, not in a thread). Set to `0` or negative to **disable**. |

Unset or empty env uses the default. Invalid values fall back to the default.

**Vault Compost (Phase C):** Player flow at **`/vault/compost`** — salvage lines are stored on `CompostLedger`; eligible items are private drafts and unplaced personal quests (see `src/lib/vault-queries.ts` `compostEligibleWhere`). Batch size cap is `COMPOST_MAX_SOURCES` in `src/lib/vault-compost.ts` (not env in v1).

## GitHub Codespaces

In GitHub Codespaces, run `vercel link` then `npm run env:pull` once to populate `.env.local`. If you don't have Vercel access, copy `.env.example` to `.env` and add `DATABASE_URL` from your team.

---

## Confirm you have database access

Use this checklist to confirm `DATABASE_URL` is set and the app can reach the database.

1. **Get env locally**
   - **With Vercel access:** In the repo root run `vercel link` (once), then `npm run env:pull`. This creates/overwrites `.env.local` with `DATABASE_URL` and other vars from the project.
   - **Without Vercel access:** Copy `.env.example` to `.env` and add the real `DATABASE_URL` value you received from your team (e.g. from a password manager). Do not commit `.env`.

2. **Verify env and database**
   - From the repo root run: `npm run smoke`
   - The script loads `.env.local` then `.env` and checks for `DATABASE_URL` and DB connectivity. You should see `✓ DATABASE_URL is present` and `✓ Database is reachable`.
   - If `DATABASE_URL` is reported missing, ensure `.env.local` (or `.env`) exists in the repo root and contains a line `DATABASE_URL=...`.
   - If the database is unreachable, check the URL (typos, network, firewall) or confirm you are using the same source as the Vercel project (e.g. the URL from the Vercel dashboard).

3. **Run the app**
   - `npm run dev` then open http://localhost:3000. Next.js loads `.env.local` automatically. The front page should load without `Environment variable not found: DATABASE_URL`.

If any step fails, fix it before the next. The most common cause of the front-page error is step 1 not done (no `.env.local` or `.env` with `DATABASE_URL`).

---

## Running seed scripts

Seed scripts (e.g. `npm run seed:cert:cyoa`, `npm run seed:onboarding`, `npm run db:seed`) use the database and **require `DATABASE_URL`** to be set. If you run a seed without it, the script will exit with a short message pointing here and to `npm run env:pull` / `npm run smoke`.

1. **Get env first**: Run `npm run env:pull` (if you have Vercel access) or copy `.env.example` to `.env` and add the URL from your team.
2. **Optional check**: Run `npm run smoke` to confirm `DATABASE_URL` is present and the database is reachable.
3. **Then run the seed**: e.g. `npm run seed:cert:cyoa` or `npm run seed:onboarding`.

---

## Diagnose production (read-only, before any changes)

**Run this first** when prod login/signup fails. It does NOT modify the database — it only reports schema and migration state so you can identify root cause before applying fixes.

```bash
DATABASE_URL="<your-production-url>" npm run diagnose:prod-db
```

Output includes:
- Which migrations have been applied
- Whether `players` has `archetypeId` (current) or `playbookId` (old)
- Whether `archetypes` or `playbooks` table exists
- Row counts and admin status

**If you see "Schema mismatch"**: Prod DB has old schema; run `prisma migrate deploy` against prod. The playbook→archetype migration renames columns (does not drop data).

**If schema is correct**: Issue may be missing seed data, connection, or env. Run seed and ensure-admin-local.

### P3009 / P3018: Failed migration (Vercel build)

When the Vercel build fails with `Error: P3009` ("migrate found failed migrations") or `P3018` ("relation already exists"), a migration was partially applied or is in a failed state.

**If the table already exists** (P3018 / "relation X already exists"): Mark as applied so Prisma skips it:

```bash
npx tsx scripts/with-env.ts "npx prisma migrate resolve --applied 20260311000000_add_spec_kit_backlog"
```

**If the table does not exist** (P3009 only): Mark as rolled back so Prisma will retry it:

```bash
npx tsx scripts/with-env.ts "npx prisma migrate resolve --rolled-back 20260311000000_add_spec_kit_backlog"
```

Use your production `DATABASE_URL` (from `npm run env:pull` or Vercel Dashboard). For a different migration, use its name from `diagnose:prod-db` output.

After resolving, push a commit or trigger a redeploy.

---

## Point-in-time Recovery (PITR)

If production data was lost (e.g. accidental `db:reset` against prod), Prisma Postgres PITR can restore to a previous point in time.

1. **Prisma Cloud console** → your project → **Backups**
2. Select a timestamp before the incident (e.g. "8pm March 15")
3. Click **Restore** — Prisma creates a new database from that snapshot
4. Update `DATABASE_URL` in Vercel to point to the restored database URL
5. Run `npm run db:post-restore` to fix schema drift and verify

**PITR retention:** Prisma Postgres free tier retains 7 days.

**Post-restore:** The restored DB may have schema drift (columns added via `db push` after the backup). Run `npm run db:post-restore` to apply missing columns and verify. See [docs/INCIDENTS.md](./INCIDENTS.md).

---

## Daily snapshot cron (belt-and-suspenders)

Prisma PITR is the primary backup. For extra safety, run `npm run prod:snapshot` daily. It writes row-count metadata to `backups/SNAPSHOT_LOG.md` (gitignored). Run `npm run snapshot:verify` to confirm the latest snapshot is &lt; 25 hours old.

**Local cron** (recommended for maintainers with prod access):

1. Ensure `.env.local` has production `DATABASE_URL` (or use `vercel env pull`).
2. Add to crontab (`crontab -e`):
   ```
   0 0 * * * cd /path/to/bars-engine && npm run prod:snapshot >> /tmp/prod-snapshot.log 2>&1
   ```
   Replace `/path/to/bars-engine` with your repo path. Runs daily at 00:00 UTC.

**Vercel cron:** Would require a serverless function with DB access and external storage (e.g. Vercel Blob) for snapshot output. Use local cron or GitHub Actions if you need automated runs from CI.

---

## AI Tool Credential Isolation

If you use AI-managed copies of the repo (e.g. Gemini at `~/.gemini/antigravity/bars-engine/web/`), they share the same `DATABASE_URL` and can mutate production data.

**Recommendation:** Use a separate `DATABASE_URL` for AI tool copies:

- Create a dedicated development/staging database (e.g. Prisma Postgres free tier, or local Docker)
- In the AI copy's `.env.local` (e.g. `~/.gemini/antigravity/bars-engine/web/.env.local`), set `DATABASE_URL` to that dev database instead of production
- Never commit production URLs; ensure `.env.local` is gitignored

This prevents accidental `db:reset` or schema changes from running against production.

---

## Production Demo Readiness

When production cannot log in or sign up (or admin credentials fail), run these steps against the **production** database. Get the production `DATABASE_URL` from Vercel Dashboard → Settings → Environment Variables (Production scope).

1. **Diagnose first** (read-only): `DATABASE_URL="<prod>" npm run diagnose:prod-db`

2. **Verify production DB state**
   ```bash
   DATABASE_URL="<your-production-url>" npm run verify:prod-db
   ```
   Reports row counts and whether `admin@admin.local` exists with admin role. Exit 0 = ready; non-zero = run seed and ensure-admin.

3. **Verify connectivity** (optional)
   ```bash
   DATABASE_URL="<your-production-url>" npm run smoke
   ```
   Confirms `DATABASE_URL` is present and database is reachable.

4. **Seed the database** (creates roles, nations, archetypes, bars, etc.)
   ```bash
   DATABASE_URL="<your-production-url>" npm run db:seed
   ```

5. **Ensure admin@admin.local** (canonical demo admin)
   ```bash
   DATABASE_URL="<your-production-url>" npm run ensure:admin-local
   ```
   Credentials: `admin@admin.local` / `password`. Log in at `/conclave`, then access `/admin`. Idempotent — safe to run multiple times.

6. **Optional**: Create invite links for signup flows:
   ```bash
   DATABASE_URL="<your-production-url>" npx tsx scripts/create-invite.ts <TOKEN> <MAX_USES>
   ```

**Note**: Never commit production `DATABASE_URL` to the repo. Use env vars or a secure secret manager.

---

---

## Python Backend (Game Master Agents)

The Python FastAPI backend (`backend/`) runs the Game Master agents (Architect, Sage, Shaman, etc.). Vercel does not support Python serverless, so the backend is deployed separately (Render canonical; Railway legacy/rollback; or Fly.io).

### Running the backend locally

From the repo root:

```bash
npm run dev:backend
```

This starts the backend at `http://localhost:8000`. The backend reads `DATABASE_URL` and `OPENAI_API_KEY` from the root `.env.local` (or `.env`). For local dev, set `NEXT_PUBLIC_BACKEND_URL=http://localhost:8000` in `.env.local` so the frontend uses the local backend instead of a deployed one.

**Run agent scripts from Cursor**: Agent scripts (sage:brief, run:parallel-feature, etc.) auto-start the backend when needed. See [docs/AGENT_WORKFLOWS.md](AGENT_WORKFLOWS.md) for run-from-Cursor flows and MCP tools.

### Frontend (Vercel)

| Env | Purpose | When to set |
|-----|---------|-------------|
| `NEXT_PUBLIC_BACKEND_URL` | URL of the deployed Python backend (e.g. `https://bars-backend-5fhb.onrender.com`) | Set for Production and Preview when backend is deployed. Omit or leave empty to use fallback (direct OpenAI or deterministic logic). |

### Backend (Render canonical / Railway legacy / Fly.io)

Set these in the backend service's environment:

| Env | Purpose |
|-----|---------|
| `DATABASE_URL` | Same production Postgres URL as Vercel. Backend and Next.js share the database. |
| `OPENAI_API_KEY` | Required for AI agents. Same key as Vercel. |
| `REPLICATE_API_TOKEN` | Optional. Required for sprite generation (`SPRITE_GENERATION_ENABLED=1`). Get from [replicate.com/account/api-tokens](https://replicate.com/account/api-tokens). Set in `.env.local` (local) and Vercel dashboard (production). |
| `SPRITE_GENERATION_ENABLED` | Set to `1` to activate walkable sprite generation via Replicate. Default off (stub mode). |
| `CORS_ORIGINS` | Comma-separated allowed origins. Must include your Vercel app URL(s), e.g. `https://bars-engine.vercel.app,https://bars-engine-*.vercel.app` |
| `PORT` | Injected by Railway/Render. Backend listens on this port. |

**CORS**: If the frontend gets CORS errors when calling the backend, add the exact Vercel URL (and preview URLs if needed) to `CORS_ORIGINS`.

---

## Council menu export

The six-faces council reads Wendell's sealed Tap the Vein morning menu from
`GET /api/tap-the-vein/menu` (TTV-MENU). The response holds his kept lines and
the Lens goal each is bridged to, never the free write.

| Variable | Required | Meaning |
|----------|----------|---------|
| `COUNCIL_MENU_TOKEN` | yes, for the export | Read-only secret for this one route. The council sends it as `?token=` (the Vercel connector cannot send headers; Wendell's ruling `mm-menu-transport`, 2026-10-09) or as `Authorization: Bearer`. It shows in request logs, so rotate it by changing this value. The same value is saved on the council board. |
| `COUNCIL_MENU_PLAYER_ID` | yes, for the export | The player whose menu the council reads. The menu step in Tap the Vein shows it above "Into the day", with a Copy id button. |

Without both, the route answers `503` to every caller.

---

## Cron Jobs

### `CRON_SECRET`

**TODO (pre-production):** This env var must be added to Vercel before cron endpoints go live.

| | |
|---|---|
| **Purpose** | Authenticates Vercel Cron (or any external scheduler) against cron API routes. |
| **Format** | Any high-entropy secret string. Generate with: `openssl rand -hex 32` |
| **Vercel** | Settings → Environment Variables → add `CRON_SECRET` for Production (and Preview if desired). |
| **Local** | Add `CRON_SECRET=<any-value>` to `.env.local` if you need to test cron routes locally. |

Cron routes check `Authorization: Bearer <CRON_SECRET>` and return `401` if it is missing or wrong.

### Configured cron endpoints

| Route | Schedule | Description |
|---|---|---|
| `/api/cron/character-sheet-reminder` | `0 16 10-12 2,5,8,11 *` | The character sheet's quarterly reminder, with the blank PDF attached. Scheduled in `vercel.json`. Days two and three finish anything day one left. `?dryRun=1` reports without sending. |
| `/api/cron/abandon-sessions` | `0 * * * *` (hourly) | Mark orientation sessions inactive > 24 h as abandoned. Not yet in `vercel.json`. |

**TODO:** Add the abandon-sessions entry to the `crons` array in `vercel.json`:
```json
{
  "crons": [
    { "path": "/api/cron/abandon-sessions", "schedule": "0 * * * *" }
  ]
}
```

---

## Production recovery (after DB reset or first deploy)

Same as above; see **Production demo readiness**. The canonical admin for demos is `admin@admin.local` (from seed / `ensure-admin-local`). The `create-admin` script creates `admin@bars-engine.local` / `veritaserum` — a different account.

## Drive export (`foundry_file_export_drive`)

Copies a Foundry file or a board still into one Google Drive folder, for a chat that cannot show an MCP image. The
tool refuses until both variables are set in Vercel (Production), followed by a new deployment.

| Variable | Value |
|---|---|
| `FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON` | the whole key file of a Google Cloud service account, with the Drive API enabled in its project |
| `FOUNDRY_DRIVE_EXPORT_FOLDER_ID` | the id at the end of the folder's Drive link |

Put the folder in a **shared drive** and add the service account's email to that drive as Contributor. A service
account has no storage of its own, so Google refuses its uploads into a personal My Drive folder. The person reading
the pictures needs access to the same shared drive.

