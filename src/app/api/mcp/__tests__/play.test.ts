import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
// One store per client, so the two clients share nothing but the recorded words.
const stores = vi.hoisted(() => ({ current: new Map<string, unknown>() }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/board/store', () => ({
  latestDoc: async (_b: string, _c: string, id: string) => stores.current.get(id) ?? null,
  findDocs: vi.fn(), findDocsPage: vi.fn(), headsAudit: vi.fn(), latestSource: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/board/session-write', () => ({
  sessionWrite: async (_db: unknown, docs: { docId: string; data: unknown }[]) => {
    for (const d of docs) stores.current.set(d.docId, d.data)
    return { written: docs.map((d) => d.docId), same: 0, refused: [] }
  },
}))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))

import { POST } from '../route'

type Client = { header?: string; query?: string }
const call = (client: Client, name: string, args: Record<string, unknown>) => POST({
  nextUrl: { searchParams: new URLSearchParams(client.query ? { token: client.query } : {}) },
  headers: new Headers(client.header ? { authorization: client.header } : {}),
  json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
} as never)
const payload = async (res: Response) => {
  const body = await res.json()
  return { isError: body.result.isError as boolean | undefined, data: JSON.parse(body.result.content[0].text) }
}

/** A recorded chat: natural-language what's-next, the numbered moves, a pick, the next state. */
const TRANSCRIPT = [
  "what's next?", '1', 'A garden party where my friends feel at home', 'I want to feel peaceful and blissful',
  'I keep putting it off', '1 5', "I'm not good enough, and I'm not ready", 'skip',
  'ok what can I do now?', 'scream into a pillow', '1', 'I noticed the room I already have', '1',
]

async function replay(client: Client, play: string) {
  const out = [await payload(await call(client, 'play_read', { play }))]
  for (const say of TRANSCRIPT) out.push(await payload(await call(client, 'play_say', { play, say })))
  return out.map((o) => {
    expect(o.isError).toBeFalsy()
    const { text, digest, choices, screen, error } = o.data
    return { text, digest, choices, screen, error }
  })
}

describe('the core loop over MCP', () => {
  beforeEach(() => { process.env.COUNCIL_MENU_TOKEN = 'menu' })

  it('lists play_read and play_say', async () => {
    const { data } = await payload(await call({ header: 'Bearer menu' }, 'whoami', {}))
    expect(data.tools).toEqual(expect.arrayContaining(['play_read', 'play_say']))
  })

  it('two clients replaying the same chat get byte-identical move lists and digests', async () => {
    stores.current = new Map()
    const a = await replay({ header: 'Bearer menu' }, 'client-a')
    stores.current = new Map()
    const b = await replay({ query: 'menu' }, 'client-b')
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
    const moves = a.find((v) => v.screen === 'moves')!
    expect(moves.text).toMatch(/^BAR 1\. You feel /)
    expect(a.at(-1)!.screen).toBe('refined')
  })

  it('refuses a reply naming no offered move with the list again, and the server renders the lines', async () => {
    stores.current = new Map()
    const views = await replay({ header: 'Bearer menu' }, 'client-c')
    const i = TRANSCRIPT.indexOf('scream into a pillow') + 1
    const before = views[i - 1], refused = views[i]
    expect(refused.error).toMatch(/none of the moves/)
    expect(refused.digest).toBe(before.digest)
    expect(refused.choices).toEqual(before.choices)
    expect(refused.text.endsWith(before.text)).toBe(true)
  })

  it('refuses a bad game name and an empty reply', async () => {
    const isError = async (res: Response) => (await res.json()).result.isError
    expect(await isError(await call({ header: 'Bearer menu' }, 'play_read', { play: 'Bad Name!' }))).toBe(true)
    expect(await isError(await call({ header: 'Bearer menu' }, 'play_say', { play: 'x', say: ' ' }))).toBe(true)
  })
})
