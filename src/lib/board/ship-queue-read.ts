/**
 * @file The ship queue as the server can read it: open ship-next pull requests, and how many count.
 * @description The same test scripts/ship-queue.py applies: not a draft, clean, and naming a ticket that serves a goal.
 * The repo is public, so a refused or missing token falls back to an unsigned read. Reads only. A failed read throws,
 * so an unread queue is never taken for an empty one.
 */
const REPO = 'https://api.github.com/repos/johnair01/bars-engine'
const TICKET = /\bcm[a-z0-9]{23}\b/g
// Unsigned reads are limited to 60 an hour for each address, so an answer is kept for five minutes.
const TTL_MS = 5 * 60_000

export interface Queue { counted: number; waiting: number; unsure: number }
export type ReadQueue = (goalOf: (ids: string[]) => Promise<Set<string>>) => Promise<Queue>

interface Entry { draft: boolean; mergeable: string; tickets: string[] }
let kept: { at: number; entries: Entry[] } | null = null

async function get(path: string, token: string | undefined, fetcher: typeof fetch): Promise<unknown> {
  const ask = (auth?: string) => fetcher(`${REPO}${path}`, { signal: AbortSignal.timeout(5000), headers: {
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'bars-engine ship-queue',
    ...(auth ? { Authorization: `Bearer ${auth}` } : {}) } })
  let res = await ask(token)
  if (token && (res.status === 401 || res.status === 403)) res = await ask()
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return res.json()
}

export async function readEntries(token: string | undefined, fetcher: typeof fetch = fetch): Promise<Entry[]> {
  const labelled = (await get('/issues?labels=ship-next&state=open&per_page=50', token, fetcher)) as { number: number; pull_request?: unknown }[]
  return Promise.all(labelled.filter(i => i.pull_request).map(async i => {
    const p = (await get(`/pulls/${i.number}`, token, fetcher)) as { draft?: boolean; mergeable_state?: string; body?: string | null }
    return { draft: p.draft === true, mergeable: p.mergeable_state ?? 'unknown', tickets: p.body?.match(TICKET) ?? [] }
  }))
}

export async function countQueue(entries: Entry[], goalOf: (ids: string[]) => Promise<Set<string>>): Promise<Queue> {
  const goals = await goalOf([...new Set(entries.flatMap(e => e.tickets))])
  const ready = entries.filter(e => !e.draft && e.tickets.some(t => goals.has(t)))
  const counted = ready.filter(e => e.mergeable === 'clean').length
  const unsure = ready.filter(e => e.mergeable === 'unknown').length
  return { counted, unsure, waiting: entries.length - counted - unsure }
}

export const readShipQueue: ReadQueue = async (goalOf) => {
  if (!kept || Date.now() - kept.at > TTL_MS)
    kept = { at: Date.now(), entries: await readEntries(process.env.BOARD_GITHUB_TOKEN || process.env.BOARD_DISPATCH_TOKEN) }
  return countQueue(kept.entries, goalOf)
}
