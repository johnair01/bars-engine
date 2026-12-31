/**
 * @ui-bible global-user-ui-bible-v0-1
 * @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001
 * The host for a live Commons exhibit: the exhibit fills the screen and a one-line strip below it shows what the
 * player holds. Saving needs an account, so a guest can open only exhibits listed in GUEST_SLUGS: their progress waits on the device.
 */
import { notFound, redirect } from 'next/navigation'
import { getCurrentPlayer } from '@/lib/auth'
import { GUEST_SLUGS, isExhibitSlug } from '@/lib/commons/exhibit-bridge'
import ExhibitHost from './ExhibitHost'

export const dynamic = 'force-dynamic'

/** Only the creator room reads its address: which body to start on, which step, and where to walk out to. */
const PASSED = ['char', 'step', 'return'] as const

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params
  if (!isExhibitSlug(slug)) notFound()
  const player = await getCurrentPlayer()
  // A guest may play an exhibit that keeps their progress on this device until they sign in (ExhibitHost).
  if (!player && !GUEST_SLUGS.includes(slug)) redirect(`/login?returnTo=${encodeURIComponent(`/commons/play/${slug}`)}`)
  const asked = await searchParams
  const passed = new URLSearchParams()
  if (slug === 'character-creator-room-001') for (const k of PASSED) { const v = asked[k]; if (typeof v === 'string' && v.length < 300 && (k !== 'return' || /^\/(?![/\\])/.test(v))) passed.set(k, v) }
  return <ExhibitHost slug={slug} signedIn={!!player} query={passed.size ? `?${passed}` : ''} />
}
