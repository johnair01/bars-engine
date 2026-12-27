import { UI_TOKENS } from '../ui/tokens-link'

/**
 * The dev-only in-game feedback note window (public/feedback/council-feedback.js) on the /live page shell.
 *
 * The shell is the one place every /live/<game> page passes through (src/app/live/[...path]/route.ts), so a page
 * needs no edit of its own: when the flag is on, each live HTML page carries the shared UI tokens (UI_TOKENS from
 * src/lib/ui/tokens-link.ts, the same two lines the board and the look pages link) and one deferred script tag. The
 * tokens carry no data-theme, so the page follows the phone: light on a light phone, dusk on a dark one
 * (Six-faces-council uu-theme-follow). It is on by default only in a development build: local `next dev`
 * (NODE_ENV=development) or a Vercel Development or Preview deployment (VERCEL_ENV). Production is off unless
 * FEEDBACK_WIDGET=1, and FEEDBACK_WIDGET=0 turns it off everywhere; a page with the flag off gets no tokens link.
 * The tag's data-mcp is host-relative, so a preview deployment talks to its own /api/mcp and production to its own.
 */
export const FEEDBACK_SCRIPT =
  '<script src="/feedback/council-feedback.js" data-mcp="/api/mcp" data-feedback="dev" defer></script>'

export function feedbackEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.FEEDBACK_WIDGET === '1') return true
  if (env.FEEDBACK_WIDGET === '0') return false
  return env.NODE_ENV === 'development' || env.VERCEL_ENV === 'development' || env.VERCEL_ENV === 'preview'
}

/** The page with the UI tokens before its closing head tag (or prepended) and the feedback script just before its
 *  closing body tag (or appended), when the flag is on. A page with the flag off is returned unchanged. */
export function withFeedback(html: string, enabled: boolean): string {
  if (!enabled) return html
  const head = html.toLowerCase().indexOf('</head>')
  const withTokens = head === -1 ? UI_TOKENS + html : html.slice(0, head) + UI_TOKENS + html.slice(head)
  const at = withTokens.toLowerCase().lastIndexOf('</body>')
  return at === -1 ? withTokens + FEEDBACK_SCRIPT : withTokens.slice(0, at) + FEEDBACK_SCRIPT + withTokens.slice(at)
}
