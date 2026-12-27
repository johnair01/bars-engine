/**
 * The one switch for the Patreon demo. Set PATREON_DEMO_PAUSED to 1, true, on or yes in the Vercel environment and
 * redeploy the same commit: the demo's entry points show a short resting page instead. Unset it to turn the demo back on.
 * Read in src/proxy.ts, so it needs no code change and no database call.
 */
export const PATREON_RESTING_PATH = '/patreon-resting'

const DEMO_PREFIX = '/live/patreon-demo'

export function patreonDemoPaused(value: string | undefined = process.env.PATREON_DEMO_PAUSED): boolean {
  return ['1', 'true', 'on', 'yes'].includes((value ?? '').trim().toLowerCase())
}

/** True for the Patreon link itself and for every file of the live demo walk. */
export function isPatreonDemoEntry(pathname: string): boolean {
  return (
    pathname === '/patreon' ||
    pathname === '/patreon/' ||
    pathname === DEMO_PREFIX ||
    pathname.startsWith(DEMO_PREFIX + '/')
  )
}
