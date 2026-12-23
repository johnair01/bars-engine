/**
 * The shared count as a player's page and the scripted run both read it: books shipped out of the goal, the line the
 * courier says, and how many jars on the shelf stand full. Pure, so the route, the page and the run call the same code.
 * Reading needs no sign-in and no admin form; only the game master's mark writes the count (courier-server.ts).
 */
import { courierLine } from './content'

export const BOOK_GOAL = 300
/** The shelf draws one jar per this many books, so 300 books fill twelve jars. */
export const BOOKS_PER_JAR = 25
export const JARS = BOOK_GOAL / BOOKS_PER_JAR

export type SharedCountView = { shipped: number | null; goal: number; line: string | null; jars: { full: number; partial: number; total: number } }

/** `shipped` is null when the count is unset or malformed: the shelf shows empty jars and no line. */
export function sharedCountView(shipped: number | null, goal = BOOK_GOAL): SharedCountView {
  const n = shipped === null ? 0 : Math.min(Math.max(Math.floor(shipped), 0), goal)
  const total = Math.ceil(goal / BOOKS_PER_JAR)
  return {
    shipped,
    goal,
    line: courierLine(shipped, goal),
    jars: { full: Math.floor(n / BOOKS_PER_JAR), partial: (n % BOOKS_PER_JAR) / BOOKS_PER_JAR, total },
  }
}

/** The read path itself: whatever holds the count (the store on a server, a ledger in a run) is passed in. */
export async function readSharedCount(get: () => Promise<number | null> | number | null): Promise<SharedCountView> {
  return sharedCountView(await get())
}

/** The shelf and the pot total together: the pot is read through `getPot`, a count only, never a player or a crop. A failed pot read counts zero. */
export type SharedShelfView = SharedCountView & { pot: number }
export async function readSharedShelf(get: () => Promise<number | null> | number | null, getPot: () => Promise<number> | number): Promise<SharedShelfView> {
  const view = await readSharedCount(get)
  const pot = await Promise.resolve(getPot()).catch(() => 0)
  return { ...view, pot: Number.isFinite(pot) && pot > 0 ? Math.floor(pot) : 0 }
}
