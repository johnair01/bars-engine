import { GameMasterDeckReader } from '@/components/deck/GameMasterDeckReader'
import { checkAccess } from '@/lib/entitlements/gate'
import { Paywall } from '@/components/launch/Paywall'

export default async function GMDeckPage() {
  const access = await checkAccess('deck-digital')
  if (!access.allowed) return <Paywall title="Game Master Allyship Deck" message="The candidate GM deck uses existing digital deck access." authed={access.authed} returnTo="/deck/gm" />
  return <GameMasterDeckReader />
}
