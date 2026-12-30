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

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isExhibitSlug(slug)) notFound()
  const player = await getCurrentPlayer()
  // A guest may play an exhibit that keeps their progress on this device until they sign in (ExhibitHost).
  if (!player && !GUEST_SLUGS.includes(slug)) redirect(`/login?returnTo=${encodeURIComponent(`/commons/play/${slug}`)}`)
  return <ExhibitHost slug={slug} signedIn={!!player} />
}
