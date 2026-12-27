/**
 * @file Done means merged: a ticket whose result names a pull request is not done until that pull request merged.
 * @description Wendell, 2026-12-24: "Done requires merged work if the work required a PR to be open". The graph already
 * read it that way (pr-state.ts, deliveryOf); this asks at the moment a ticket is marked done or closed. It refuses only
 * what GitHub positively says is unmerged: with no token or no answer the ticket closes and the graph says `unknown`.
 */
import { deliveryOf, readPulls, type ReadPulls } from '@/lib/board/pr-state'

/** The reason that holds a finished ticket until it ships. A hold that opens with it is waiting, not stalled. */
export const WAITING_ON_MERGE = /^waiting on merge/i

const PULL_LINK = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/g

export async function unmergedRefusal(result: string, read: ReadPulls = readPulls): Promise<string | null> {
  const nodes = [...result.matchAll(PULL_LINK)].map(m => `pr:${m[1]}/${m[2]}#${m[3]}`)
  if (!nodes.length) return null
  const pulls = await read(nodes)
  if (deliveryOf(pulls) !== 'blocked') return null
  const left = pulls.filter(p => !p.unread && !p.merged).map(p => `${p.node.slice(3)} is ${p.state === 'open' ? (p.draft ? 'a draft' : 'open') : 'closed unmerged'}`)
  return `not done: ${left.join(', ')}. Done means merged. Get it shipped (mark it ready and label it ship-next), `
    + 'release the ticket with hold and a reason that starts "waiting on merge", and close it after it merges. '
    + 'If other work replaced it, name the pull request that landed.'
}
