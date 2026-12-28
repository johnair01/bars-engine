/**
 * @route GET /api/board/github-signin-check
 * @entity SYSTEM
 * @description Says whether this deployment can trade its Vercel sign-in for a GitHub token at Octo STS and read with
 *   it (src/lib/board/octo-sts.ts). Answers statuses and the sign-in's issuer, subject and audience; never a token.
 * @permissions COUNCIL_MENU_TOKEN
 * @example GET /api/board/github-signin-check
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { checkSignIn, claimsOf, STS_REPOS } from '@/lib/board/octo-sts'
import { councilCaller } from '@/lib/work/lanes'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  // Vercel puts the function's token on the request; VERCEL_OIDC_TOKEN exists only in builds and local development.
  const oidc = req.headers.get('x-vercel-oidc-token')
  if (!oidc) return NextResponse.json({ error: 'this deployment got no Vercel OIDC token' }, { status: 503, headers: NO_STORE })
  const results = await Promise.all(STS_REPOS.map(repo => checkSignIn(repo, oidc)))
  return NextResponse.json({ claims: claimsOf(oidc), results }, { headers: NO_STORE })
}
