import { redirect } from 'next/navigation'

/**
 * @page /campaign/board
 * @entity CAMPAIGN
 * @description Retired campaign gameboard. Old links land on the campaign's hub. Boards are for parties, not worlds.
 * @permissions public
 * @searchParams ref:string (campaign reference, optional, defaults to 'bruised-banana')
 * @relationships CAMPAIGN (hub)
 * @dimensions WHO:player, WHAT:redirect, WHERE:campaign
 * @example /campaign/board?ref=bruised-banana
 * @agentDiscoverable false
 */
export default async function RetiredGameboardPage(props: { searchParams: Promise<{ ref?: string | string[] }> }) {
  const { ref } = await props.searchParams
  const asked = (Array.isArray(ref) ? ref[0] : ref)?.trim() || 'bruised-banana'
  redirect(`/campaign/hub?ref=${encodeURIComponent(asked)}`)
}
