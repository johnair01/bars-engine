import type { Metadata } from 'next'
import { AltarApp } from '@/components/valkyrie-party/AltarApp'
import { requireSignedInForPartyPage } from '@/lib/party-access'

// Private: asks for a sign-in before it shows anything (Wendell, 2026-12-07).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Valkyrie Party Altar',
  description: 'Shared altar board for Valkyrie party blessings, memories, photos, and keepsakes.',
}

export default async function ValkyriePartyAltarPage() {
  await requireSignedInForPartyPage('/valkyrie-party/altar')
  return <AltarApp />
}
