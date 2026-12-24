/**
 * The six Game Masters steward the graph (Wendell, 2026-12-24: "The game masters are also the stewards of the graph and
 * as such should be holacratically maintaining and healing it"). Holacratically here means a role holds a domain and acts
 * in it without asking; it asks only to change another role's domain. There are no meetings (st-frameworks-cut).
 *
 * Each face holds the faults of one kind of tear. A fault with one right answer is repaired in its steward's name when
 * the graph is read with `fix`; a fault with a choice in it is that steward's to work, as a ticket.
 */
import type { Fault, FaultKind } from './doctor'

export type Face = 'shaman' | 'challenger' | 'regent' | 'architect' | 'diplomat' | 'sage'

/** What each face keeps true. One sentence each, and the faults below are how it is broken. */
export const DOMAINS: Record<Face, string> = {
  shaman: 'What he said reaches everything that waited on it.',
  challenger: 'No two facts in the graph contradict each other.',
  regent: 'Work rests or closes only with its reason written down.',
  architect: 'Every dependency is a link the graph can follow.',
  diplomat: 'Every card in front of him says what it is for.',
  sage: 'Every piece of ready work names the goal it serves.',
}

/** Every fault has exactly one steward: a new FaultKind without one does not compile. */
export const STEWARD: Record<FaultKind, Face> = {
  'card-for-finished-work': 'shaman',
  'ready-but-blocked': 'challenger',
  'closer-finished-blocker-open': 'challenger',
  'closed-without-leftovers': 'regent',
  'hold-unexplained': 'regent',
  'blocker-gone': 'regent',
  'hold-link-missing': 'architect',
  'blocks-link-dropped': 'architect',
  'blocker-without-ticket': 'architect',
  'card-without-link': 'diplomat',
  'ready-without-goal': 'sage',
}

/** Each steward's own list: what is torn in its domain now, and how much of it this run mended. */
export function byStewards(faults: Fault[]) {
  return (Object.keys(DOMAINS) as Face[]).map((face) => {
    const own = faults.filter((f) => STEWARD[f.kind] === face)
    return { face, keeps: DOMAINS[face], open: own.filter((f) => !f.repaired).length, repaired: own.filter((f) => f.repaired).length }
  })
}
