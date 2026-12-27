/**
 * @file The state of a pull request the graph links to (`pr:owner/repo#n`), read from GitHub when asked.
 * @description A done ticket is delivered only if its pull request merged (record graph-logjam-regression-001). The
 * state is never stored or guessed: no token, a refusal or a timeout answers `unread`, which stays unknown. Reads only;
 * nothing here merges, closes or labels. Answers are kept in memory for a minute so one walk does not ask twice.
 * Token: BOARD_GITHUB_TOKEN, else BOARD_DISPATCH_TOKEN. A caller may ask for `keyless`: if GitHub refuses the token
 * (401), the same read is tried without one, which answers for public repositories only, 60 times an hour per address.
 * Only the merge gate asks, so bulk reads do not spend that allowance.
 */
export interface Pull {
  node: string
  readAt: string
  /** Why GitHub's state could not be read. When set, no other field is. */
  unread?: string
  state?: 'open' | 'closed'
  merged?: boolean
  draft?: boolean
  conflicting?: boolean
  /** Read only for an open pull request labelled ship-next. */
  checks?: 'passing' | 'failing' | 'pending' | 'unread'
  labels?: string[]
  head?: string
}

export type ReadPulls = (nodes: string[]) => Promise<Pull[]>

export const MAX_PULLS = 60
const TTL_MS = 60_000
const cache = new Map<string, { at: number; pull: Pull }>()

async function get(url: string, token: string | null, fetcher: typeof fetch) {
  const res = await fetcher(url, { signal: AbortSignal.timeout(5000), headers: {
    ...(token ? { Authorization: `Bearer ${token}` } : {}), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'bars-engine pr-state' } })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return res.json() as Promise<Record<string, unknown>>
}

export async function readPull(node: string, token: string | undefined, fetcher: typeof fetch = fetch, keyless = false): Promise<Pull> {
  const readAt = new Date().toISOString()
  const m = node.match(/^pr:([\w.-]+)\/([\w.-]+)#(\d+)$/)
  if (!m) return { node, readAt, unread: 'not a pull request id' }
  if (!token) return { node, readAt, unread: 'no GitHub token' }
  const repo = `https://api.github.com/repos/${m[1]}/${m[2]}`
  try {
    let key: string | null = token
    let p: Record<string, unknown>
    try {
      p = await get(`${repo}/pulls/${m[3]}`, key, fetcher)
    } catch (e) {
      if (!keyless || !(e instanceof Error) || e.message !== 'GitHub answered 401') throw e
      key = null
      // A private repository answers 404 here; the refused key is the fact worth reporting.
      p = await get(`${repo}/pulls/${m[3]}`, key, fetcher).catch(() => { throw e })
    }
    if (p.state !== 'open' && p.state !== 'closed') return { node, readAt, unread: 'no state in the answer' }
    const labels = Array.isArray(p.labels) ? p.labels.map(l => String((l as { name?: unknown }).name ?? '')) : []
    const head = String((p.head as { sha?: unknown } | undefined)?.sha ?? '')
    const pull: Pull = { node, readAt, state: p.state, merged: p.merged === true, draft: p.draft === true,
      conflicting: p.mergeable_state === 'dirty', labels, head }
    if (pull.state === 'open' && labels.includes('ship-next') && head) {
      try {
        const runs = ((await get(`${repo}/commits/${head}/check-runs?per_page=100`, key, fetcher)).check_runs ?? []) as
          { status?: string; conclusion?: string | null }[]
        pull.checks = runs.some(r => ['failure', 'timed_out', 'cancelled', 'action_required'].includes(r.conclusion ?? '')) ? 'failing'
          : runs.some(r => r.status !== 'completed') ? 'pending' : 'passing'
      } catch { pull.checks = 'unread' }
    }
    return pull
  } catch (e) {
    return { node, readAt, unread: e instanceof Error ? e.message : String(e) }
  }
}

/** At most MAX_PULLS are read; the rest answer `unread`, so a cut list is never taken for a merged one. */
const readAll = async (nodes: string[], keyless: boolean) => {
  const token = process.env.BOARD_GITHUB_TOKEN || process.env.BOARD_DISPATCH_TOKEN
  return Promise.all([...new Set(nodes)].map(async (node, i) => {
    const hit = cache.get(node)
    if (hit && Date.now() - hit.at < TTL_MS) return hit.pull
    if (i >= MAX_PULLS) return { node, readAt: new Date().toISOString(), unread: `only ${MAX_PULLS} pull requests are read at once` }
    const pull = await readPull(node, token, fetch, keyless)
    if (!pull.unread) cache.set(node, { at: Date.now(), pull })
    return pull
  }))
}

export const readPulls: ReadPulls = nodes => readAll(nodes, false)
/** readPulls for the merge gate: a refused token falls back to a keyless read of a public repository. */
export const readPullsKeyless: ReadPulls = nodes => readAll(nodes, true)

export type Delivery = 'delivered' | 'blocked' | 'unknown'

/** What a done ticket's pull requests say: any still open blocks; then anything unread is unknown; then a merge delivers. */
export function deliveryOf(pulls: Pull[]): Delivery {
  if (pulls.some(p => p.state === 'open')) return 'blocked'
  if (!pulls.length || pulls.some(p => p.unread)) return 'unknown'
  return pulls.some(p => p.merged) ? 'delivered' : 'blocked'
}

/** Why an open pull request labelled ship-next should not ship; empty when nothing contradicts the label. */
export function shipNextProblems(p: Pull): string[] {
  if (p.state !== 'open' || !p.labels?.includes('ship-next')) return []
  return [p.draft ? 'draft' : '', p.conflicting ? 'conflicting' : '', p.checks === 'failing' ? 'failing checks' : ''].filter(Boolean)
}
