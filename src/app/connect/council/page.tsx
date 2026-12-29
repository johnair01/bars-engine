import Link from 'next/link'
import { logout } from '@/actions/logout'
import { getCurrentPlayer } from '@/lib/auth'
import { acceptCouncilInviteForPlayer, resolveCouncilAccess } from '@/lib/council/access'
import { publicOrigin } from '@/lib/mcp-oauth'

export const dynamic = 'force-dynamic'

/** @ui-bible global-user-ui-bible-v0-1 (plain words; someone let in is not told how to get in)
 * Landing page for an invite to the Council Board. A verified email accepts on sign-in; an email/password account needs the invite secret from the link.
 */
export default async function ConnectCouncilPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = searchParams ? await searchParams : {}
  const inviteToken = typeof params.invite === 'string' && params.invite.trim() ? params.invite.trim() : undefined
  // A helper link lands here after joining; the campaign it came from is one press away.
  const campaign = typeof params.campaign === 'string' && /^[a-z0-9-]{1,120}$/.test(params.campaign) ? params.campaign : undefined
  const player = await getCurrentPlayer()
  let access = player ? await resolveCouncilAccess(player.id) : null
  let refusedInvite = false
  if (player && !access && inviteToken) {
    const accepted = await acceptCouncilInviteForPlayer(player.id, player.contactValue, { inviteToken }).catch(() => false)
    if (accepted) access = await resolveCouncilAccess(player.id)
    else refusedInvite = true
  }
  const mcpUrl = `${publicOrigin()}/api/mcp`
  const returnPath = `/connect/council${inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ''}`

  return (
    <main className="min-h-screen bg-black text-white p-6 flex items-center justify-center">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 space-y-5">
        <div className="text-4xl">🛡️</div>
        <h1 className="text-2xl font-bold">Council Board access</h1>
        {!access && (
          <p className="text-zinc-300 text-sm">
            Council MCP access is invite-only. Sign in with the Google or GitHub account that uses the invited email
            address, or open the invite link sent to that address and sign in or create an account.
          </p>
        )}
        <div className="rounded-xl border border-zinc-800 bg-black/50 p-4 text-sm">
          <div className="text-xs uppercase tracking-wide text-zinc-500 mb-1">MCP server URL</div>
          <code className="break-all text-purple-300">{mcpUrl}</code>
        </div>
        {!player ? (
          <div className="flex flex-wrap gap-3">
            <Link href={`/login?returnTo=${encodeURIComponent(returnPath)}`} className="rounded-lg bg-purple-600 px-4 py-2 font-semibold hover:bg-purple-500">
              Sign in
            </Link>
            <Link href={`/signup?returnTo=${encodeURIComponent(returnPath)}`} className="rounded-lg border border-zinc-700 px-4 py-2 font-semibold hover:bg-zinc-800">
              Create an account
            </Link>
          </div>
        ) : access ? (
          <div className="space-y-3">
            <p className="text-emerald-300 text-sm">
              Signed in as <strong>{player.name}</strong>. Council access is active
              {access.kind === 'member' ? ` with the ${access.role} role` : ''}. To use the game from an AI app, add the MCP
              server URL there and sign in with this account. You can also play here without one.
            </p>
            {campaign && (
              <Link href={`/campaign/${campaign}/home?joined=true`} className="inline-block rounded-lg bg-purple-600 px-4 py-2 font-semibold hover:bg-purple-500">
                Go to your campaign
              </Link>
            )}
            {(access.kind === 'owner' || (access.kind === 'member' && access.role === 'steward')) && (
              <Link href="/board/council/access" className="inline-block rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold hover:bg-zinc-800">
                Manage invites
              </Link>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-amber-300 text-sm">
              Signed in as <strong>{player.name}</strong>, but this account has no Council invite yet.{' '}
              {refusedInvite
                ? 'This invite link is expired, revoked or for another email address.'
                : 'Use the invite link sent to the invited email address, or sign in with Google or GitHub using that address.'}
            </p>
            <form action={logout}>
              <button type="submit" className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold hover:bg-zinc-800">
                Sign out to use another account
              </button>
            </form>
          </div>
        )}
      </div>
    </main>
  )
}
