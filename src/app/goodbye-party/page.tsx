import type { Metadata } from 'next'
import { GoodbyePartyApp } from '@/components/goodbye-party/GoodbyePartyApp'
import { requireSignedInForPartyPage } from '@/lib/party-access'

// Private: asks for a sign-in before it shows anything (Wendell, 2026-12-07).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Goodbye Yellow Brick Road',
  description: 'One night, one Oracle, three cards in your hand. Wendell\'s Portland send-off.',
}

export default async function GoodbyePartyPage() {
  await requireSignedInForPartyPage('/goodbye-party')
  return <GoodbyePartyApp />
}
