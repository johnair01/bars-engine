import type { Metadata } from 'next'
import { PartyApp } from '@/components/valkyrie-party/PartyApp'
import { requireSignedInForPartyPage } from '@/lib/party-access'

// Private: asks for a sign-in before it shows anything (Wendell, 2026-12-07).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Valkyrie Party',
  description: 'Oracle, quests, altar, and party care tools for Valkyrie birthday.',
}

export default async function ValkyriePartyPage() {
  await requireSignedInForPartyPage('/valkyrie-party')
  return <PartyApp />
}
