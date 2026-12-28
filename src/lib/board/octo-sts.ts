/**
 * @file Proof that the board can sign in to GitHub with no copied token (ticket cmy4vt7p20vhh9o996jkw1xs8): trade the
 * Vercel Function's own OIDC token for a one-hour GitHub token at Octo STS, under the repo's
 * .github/chainguard/board-signin.sts.yaml (kept in the council repo, the private one that needs a sign-in), and read one
 * pull request list with it. Nothing else reads this token yet.
 * No token, Vercel's or GitHub's, is ever returned or logged.
 */
export const STS_REPOS = ['wendell-britt/six-faces-council'] as const
export const STS_IDENTITY = 'board-signin'

export interface SignInCheck {
  repo: string
  /** Octo STS's status for the exchange. */
  exchange: number
  /** GitHub's status for a pull request read with the traded token; absent when nothing was traded. */
  read?: number
  /** Why it failed, as the service said it. */
  why?: string
}

/** The claims a trust policy matches on. They name the caller and are not secrets; the signature is left out. */
export function claimsOf(jwt: string): { iss?: string; sub?: string; aud?: string } {
  try {
    const { iss, sub, aud } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'))
    return { iss, sub, aud }
  } catch {
    return {}
  }
}

export async function checkSignIn(repo: string, oidc: string, fetcher: typeof fetch = fetch): Promise<SignInCheck> {
  try {
    const q = new URLSearchParams({ scope: repo, identity: STS_IDENTITY })
    const res = await fetcher(`https://octo-sts.dev/sts/exchange?${q}`, {
      headers: { Authorization: `Bearer ${oidc}` }, signal: AbortSignal.timeout(8000) })
    const body = await res.text()
    if (!res.ok) return { repo, exchange: res.status, why: body.slice(0, 300) }
    const token = (JSON.parse(body) as { token?: string }).token
    if (!token) return { repo, exchange: res.status, why: 'no token in the answer' }
    const read = await fetcher(`https://api.github.com/repos/${repo}/pulls?per_page=1&state=all`, {
      signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'bars-engine sts-check' } })
    return { repo, exchange: res.status, read: read.status }
  } catch (e) {
    return { repo, exchange: 0, why: e instanceof Error ? e.name : 'unknown' }
  }
}
