/**
 * Private cultivation signing isolation. Shared Council tokens, read-only grants and fallback session keys must never
 * authorize private player BAR access.
 */
export function privatePlayAuthConfigured(): boolean {
  const menu = process.env.COUNCIL_MENU_TOKEN
  const oauth = process.env.MCP_OAUTH_SECRET
  const session = process.env.PLAYER_SESSION_SECRET || oauth
  return Boolean(oauth && oauth.length >= 32 && oauth !== menu && session && session.length >= 32 && session !== menu)
}
