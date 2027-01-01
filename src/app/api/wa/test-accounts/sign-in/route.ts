/**
 * Signs a test account in from the link `POST /api/wa/test-accounts` returned, so an automated test never types a
 * password. The link is signed, expires in five minutes, works once (it rotates the password hash) and only ever
 * signs in `wa-test-<hex>@test.invalid` accounts. See src/lib/wa/test-signin.ts.
 */
import type { NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth-utils'
import { WA_ADMIN_API_TOKEN } from '@/lib/wa/config'
import { generatedTestPlayerBinding, isTestAccountEmail } from '@/lib/wa/test-accounts'
import { checkSignInToken, safeReturnPath } from '@/lib/wa/test-signin'
import { randomBytes } from 'node:crypto'
import { setPlayerSessionCookie } from '@/lib/player-session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PRIVATE_HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
const refused = () => Response.json({ error: 'not available' }, { status: 404, headers: PRIVATE_HEADERS })

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? ''
  if (!WA_ADMIN_API_TOKEN || !token) return refused()

  // The token names an email; look the account up once and check the link against the hash it holds now.
  const [body] = token.split('.')
  let email = ''
  try {
    email = String((JSON.parse(Buffer.from(body ?? '', 'base64url').toString('utf8')) as { email?: string }).email ?? '')
  } catch {
    return refused()
  }
  if (!isTestAccountEmail(email) || email !== email.trim().toLowerCase()) return refused()
  const account = await db.account.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, players: { select: { id: true }, take: 2 } },
  })
  const check = checkSignInToken(token, WA_ADMIN_API_TOKEN, () => account?.passwordHash ?? null)
  if (!check.ok || !account?.passwordHash || account.players.length !== 1) return refused()
  const playerId = account.players[0].id
  // New links bind a single actor. Five-minute legacy links can still redeem against the same strict factory provenance.
  if (check.playerId !== undefined && check.playerId !== playerId) return refused()
  const playerBinding = generatedTestPlayerBinding(email, playerId)
  // One use, even in concurrent requests or against a reissue: only the winning CAS may set a session cookie.
  const rotated = await db.account.updateMany({
    where: {
      id: account.id, email, emailVerifiedAt: null, passwordHash: account.passwordHash,
      players: { some: playerBinding, every: playerBinding },
    },
    data: { passwordHash: await hashPassword(randomBytes(18).toString('base64url')) },
  })
  if (rotated.count !== 1) return refused()

  const cookieStore = await cookies()
  setPlayerSessionCookie(cookieStore, playerId, 60 * 60 * 2)
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get('returnTo'))
  return new Response(null, { status: 303, headers: { ...PRIVATE_HEADERS, Location: new URL(returnTo, request.nextUrl.origin).toString() } })
}
