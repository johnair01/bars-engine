/**
 * The two fixture accounts a browser-verify run needs, on this workspace's disposable local database.
 *
 * Idempotent: `test-admin` (the seeded admin) and `foundry-partner` (a second, ordinary player) are upserted with the
 * same password the seed gives every local account. Both are proven to have an `Account` with a password hash, which is
 * what "a valid account" means here — a cookie naming a player that cannot sign in would make a two-account test a
 * one-account test with extra steps.
 *
 *   scripts/local/dev.sh run -- npx tsx scripts/local/foundry-fixtures.ts --json
 *
 * It refuses a database that is not local, by the same rule src/lib/local-db-guard.ts applies to the app, so it can
 * never create a player in production by being pointed at the wrong DATABASE_URL.
 */
import { hash } from 'bcryptjs'
import { db } from '../../src/lib/db'

const PASSWORD = 'password'

const FIXTURES = [
  { key: 'owner', playerId: 'test-admin', email: 'admin@admin.local', name: 'Admin (God Mode)' },
  { key: 'partner', playerId: 'foundry-partner', email: 'foundry.partner@conclave.local', name: 'Foundry Partner' },
]

function databaseHost(url: string): string | null {
  try {
    return new URL(url.replace(/^prisma\+postgres(ql)?:/i, 'https:').replace(/^postgres(ql)?:/i, 'https:')).hostname || null
  } catch {
    return null
  }
}

function isLocal(url: string): boolean {
  const host = (databaseHost(url) ?? '').toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost')
}

async function main() {
  const url = process.env.DATABASE_URL ?? ''
  if (!url) {
    throw new Error('DATABASE_URL is not set; run this through scripts/local/dev.sh run -- so the workspace database is used')
  }
  if (!isLocal(url)) {
    throw new Error(`refused: DATABASE_URL points at ${databaseHost(url) ?? 'an unparseable host'}, which is not a local database`)
  }

  const publicInvite = await db.invite.upsert({
    where: { token: 'PUBLIC' },
    update: {},
    create: { token: 'PUBLIC', status: 'active', maxUses: 1000, uses: 0 },
  })

  const passwordHash = await hash(PASSWORD, 10)
  const accounts = []

  for (const fixture of FIXTURES) {
    const account = await db.account.upsert({
      where: { email: fixture.email },
      update: { passwordHash },
      create: { email: fixture.email, passwordHash },
    })

    const player = await db.player.upsert({
      where: { id: fixture.playerId },
      update: { accountId: account.id, contactValue: fixture.email },
      create: {
        id: fixture.playerId,
        name: fixture.name,
        contactType: 'email',
        contactValue: fixture.email,
        inviteId: publicInvite.id,
        accountId: account.id,
        onboardingComplete: true,
      },
    })

    await db.starterPack.upsert({
      where: { playerId: player.id },
      update: {},
      create: { playerId: player.id, data: JSON.stringify({ completedBars: [], activeBars: [] }) },
    })

    const stored = await db.account.findUnique({ where: { email: fixture.email }, select: { id: true, passwordHash: true } })
    accounts.push({
      key: fixture.key,
      playerId: player.id,
      email: fixture.email,
      hasPassword: Boolean(stored?.passwordHash),
    })
  }

  const ok = accounts.every(account => account.hasPassword)
  console.log(JSON.stringify({ ok, database: databaseHost(url), accounts, why: ok ? undefined : 'an account has no password hash' }))
  if (!ok) process.exitCode = 1
}

main()
  .catch(error => {
    console.log(JSON.stringify({ ok: false, why: error instanceof Error ? error.message : String(error) }))
    process.exitCode = 1
  })
  .finally(async () => {
    await db.$disconnect()
  })
