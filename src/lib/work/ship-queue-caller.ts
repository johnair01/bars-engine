// What the ship queue's job may ask of the board (scripts/ship-queue.py): read tickets, and file its own two kinds.
const TITLES = [/^Read ship batch \d+$/, /^Fix or close #\d+ so it can ship$/]
const POST_KEYS = ['title', 'brief', 'done', 'repo', 'ruling', 'goal', 'source', 'by']

export function shipQueueCallRefusal(name: unknown, args: Record<string, unknown>): string | null {
  if (name === 'list_tickets' || name === 'read_ticket') return null
  if (name !== 'post_ticket') return 'the ship queue reads tickets and posts its own'
  if (Object.keys(args).some((k) => !POST_KEYS.includes(k))) return 'a ship ticket carries no other fields'
  if (!TITLES.some((t) => t.test(String(args.title)))) return 'not a ship queue ticket title'
  if (args.repo !== 'johnair01/bars-engine' || args.source !== 'scripts/ship-queue.py' || args.by !== 'ship-queue') return 'not filed as the ship queue'
  return null
}
