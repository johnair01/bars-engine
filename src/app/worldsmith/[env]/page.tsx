import { notFound } from 'next/navigation'
import { envError } from '@/lib/live/worldsmith'
import { WorldsmithHost } from './WorldsmithHost'

export const dynamic = 'force-dynamic'

/** The Worldsmith Workshop wrapper: the environment runs in its sandboxed live page, and this app page relays its saves to
 * /api/worldsmith/<env> with the signed-in session (ticket cmxhw9rmm02782oehbx3n6e43). */
export default async function WorldsmithPage({ params, searchParams }: { params: Promise<{ env: string }>; searchParams: Promise<{ draft?: string }> }) {
  const { env } = await params
  const { draft } = await searchParams
  if (envError(env)) notFound()
  return <WorldsmithHost env={env} draft={draft ?? null} />
}
