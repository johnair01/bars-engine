import { notFound } from 'next/navigation'
import { envError } from '@/lib/live/worldsmith'
import { LedgerPanel } from './LedgerPanel'

export const dynamic = 'force-dynamic'

/** The room's Foundry Ledger: the owner curates the exhibit here; a room-link viewer sees the published exhibit. The
 * page holds no catalog and no credential: every answer comes from /api/ledger/<room> for the signed-in session. */
export default async function LedgerPage({ params }: { params: Promise<{ env: string }> }) {
  const { env } = await params
  if (envError(env)) notFound()
  return <LedgerPanel room={env} />
}
