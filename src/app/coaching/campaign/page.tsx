import type { Metadata } from 'next'

import { CampaignWalk } from './CampaignWalk'

export const metadata: Metadata = {
  metadataBase: new URL('https://masteringallyship.com'),
  title: 'Coaching with Wendell Britt: start with your card',
  description:
    'Name a goal. Find the feelings it brings up. Then do one Emotional Alchemy move. You keep a card with your answers. Then you can book an hour of coaching with Wendell.',
}

/**
 * @page /coaching/campaign
 * @entity CAMPAIGN
 * @description The coaching campaign walk: goal, what is alive about it, the feeling wanted, an optional look at what is in
 *   the way, one Emotional Alchemy move from the cultivation contract's move table, what moved, and a card kept on a guest
 *   return code (PUT /api/patreon-demo/bar, the visitor's personal campaign, goal index PERSONAL_CAMPAIGN_GOAL). Booking with
 *   Wendell stands beside the card at the fire; the card goes to him only if the visitor ticks the box. Six-face pass
 *   campaign-charge-intake-1_2026-12-15, rulings cci-campaign-1, cci-door-1 and cci-share-1 (A, 2026-12-15).
 *   /coaching/campaign?card=<code> reopens a visitor's kept cards.
 * @permissions public
 * @relationships /coaching, src/lib/coaching/campaign-walk.ts, src/lib/cultivation/contract, /api/patreon-demo/bar
 * @dimensions WHO:client, WHAT:offer, WHERE:coaching, ENERGY:wake_up
 * @example /coaching/campaign
 * @agentDiscoverable true
 */
export default function CoachingCampaignPage() {
  return (
    <main className="min-h-screen bg-[#040a07]">
      <CampaignWalk />
    </main>
  )
}
