/**
 * Create and delete throwaway accounts for automated WorkAdventure tests.
 *
 * Auth is the same Admin API token WorkAdventure already uses (`Authorization: <token>` or `Bearer <token>`).
 * POST   -> { email, password, playerId, signInUrl }  (the password is shown once; signInUrl signs the account in,
 *            works once, and lasts five minutes. Using it replaces the password.)
 * DELETE -> body { email } deletes one test account; body { olderThanHours: n } sweeps every test account that old.
 * Only emails shaped `wa-test-<hex>@test.invalid` are ever touched (src/lib/wa/test-accounts.ts).
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { adminApiAuthorized, adminApiErrorResponse } from '@/lib/wa/admin-auth'
import { isTestAccountEmail, TEST_EMAIL_DOMAIN, TEST_EMAIL_PREFIX } from '@/lib/wa/test-accounts'
import { createDisposableTestPlayer, deleteDisposableTestPlayer } from '@/lib/wa/test-account-checkout'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  if (!adminApiAuthorized(request.headers.get('authorization'))) return adminApiErrorResponse()

  return Response.json(await createDisposableTestPlayer(request.nextUrl.origin), { status: 201 })
}

export async function DELETE(request: NextRequest) {
  if (!adminApiAuthorized(request.headers.get('authorization'))) return adminApiErrorResponse()

  let body: { email?: string; olderThanHours?: number }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return Response.json({ error: 'expected a JSON body' }, { status: 400 })
  }

  if (typeof body.olderThanHours === 'number') {
    const cutoff = new Date(Date.now() - Math.max(0, body.olderThanHours) * 3_600_000)
    const old = await db.account.findMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX, endsWith: TEST_EMAIL_DOMAIN }, createdAt: { lt: cutoff } },
      select: { email: true },
    })
    const deleted: string[] = []
    const failed: string[] = []
    for (const { email } of old.filter((a) => isTestAccountEmail(a.email))) {
      try {
        if ((await deleteDisposableTestPlayer(email)) === 'deleted') deleted.push(email)
      } catch {
        failed.push(email)
      }
    }
    return Response.json({ deleted, failed })
  }

  const email = body.email?.trim().toLowerCase() ?? ''
  if (!isTestAccountEmail(email)) {
    return Response.json({ error: `only ${TEST_EMAIL_PREFIX}<hex>${TEST_EMAIL_DOMAIN} accounts can be deleted` }, { status: 400 })
  }
  try {
    const result = await deleteDisposableTestPlayer(email)
    return result === 'deleted' ? new Response(null, { status: 204 }) : Response.json({ error: 'not found' }, { status: 404 })
  } catch (error) {
    return Response.json(
      { error: 'could not delete: the account owns rows this route does not clear', detail: String(error) },
      { status: 409 },
    )
  }
}
