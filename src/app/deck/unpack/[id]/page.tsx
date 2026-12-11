import { notFound } from 'next/navigation'
import { OpenUpUnpacking } from '@/components/deck/OpenUpUnpacking'
import { resolveOpenUpPractice } from '@/lib/allyship-deck/open-up-unpacking'

/**
 * @route /deck/unpack/[id]
 * @page /deck/unpack/:id
 * @entity SYSTEM
 * @description Shows the six Open Up unpacking questions for one Open Up card, one at a time, each with an
 *   answer box and a skip. Fixed text, no model call. ?mode=deep asks all six; the default asks four.
 * @permissions public
 * @energyCost 0 (read-only; answers stay in the browser tab)
 * @dimensions WHO:visitor, WHAT:SYSTEM, WHERE:deck, ENERGY:N/A
 * @agentDiscoverable true
 * @example /deck/unpack/WAKE-RA-SAGE?mode=deep
 */
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ mode?: string }> }

export default async function UnpackPage({ params, searchParams }: Props) {
  const { id } = await params
  const { mode } = await searchParams
  let practice
  try {
    practice = resolveOpenUpPractice(decodeURIComponent(id).trim().toUpperCase(), mode === 'deep' ? 'deep' : 'quick')
  } catch {
    notFound()
  }
  return <OpenUpUnpacking practice={practice} />
}
