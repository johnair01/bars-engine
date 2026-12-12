import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { liveUrl } from '@/lib/live/store'
import { signWorldsmithKey } from '@/lib/worldsmith/token'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Worldsmith workshop key' }

/** Opens the Architectural Workshop signed in: mints a 7-day submit key and puts it in the link's fragment, which no server reads. */
export default async function WorldsmithKey() {
  const player = await getCurrentPlayer()
  const allowed = !!player && (player.roles.some(r => r.role.key === 'admin') || (await isBoardOwner()))
  let link = ''
  let problem = ''
  if (allowed) {
    try { link = `${liveUrl('steven-architecture-workshop-004/index.html')}#k=${signWorldsmithKey(player!.id)}` }
    catch (e) { problem = e instanceof Error ? e.message : 'Could not sign a key.' }
  }
  return (
    <main style={{ maxWidth: 560, margin: '40px auto', padding: 16, font: '16px system-ui' }}>
      <h1>Workshop key</h1>
      {!player && <p>Sign in first, then come back to this page. <a href="/login?returnTo=/worldsmith/key">Sign in</a></p>}
      {player && !allowed && <p>Only an admin or the board owner can file Council tickets from the workshop.</p>}
      {problem && <p>{problem}</p>}
      {link && (<>
        <p>This link opens Architectural Workshop 004 with a key that files tickets as you for 7 days. Keep the link to yourself.</p>
        <p><a href={link} style={{ display: 'inline-block', padding: 14, background: '#344c43', color: '#f5e6cb', borderRadius: 8 }}>Open the workshop</a></p>
      </>)}
    </main>
  )
}
