/**
 * @ui-bible global-user-ui-bible-v0-1
 * @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001
 * The host for a live Commons exhibit: the exhibit fills the screen and a one-line strip below it shows what the
 * player holds. Signed-in players only, because saving needs an account.
 */
import { notFound, redirect } from 'next/navigation'
import { getCurrentPlayer } from '@/lib/auth'
import { isExhibitSlug } from '@/lib/commons/exhibit-bridge'
import ExhibitHost from './ExhibitHost'

export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isExhibitSlug(slug)) notFound()
  const player = await getCurrentPlayer()
  if (!player) redirect(`/login?callbackUrl=${encodeURIComponent(`/commons/play/${slug}`)}`)
  return <ExhibitHost slug={slug} />
}
