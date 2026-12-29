import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Way 2 on ticket cmy6b7l2l0y129o99myzuq53l: every tools/call, not only log_move, reads a field a stale chat sent as
 * JSON text where the tool publishes an array or object, and a refusal after text it could not read says to reconnect.
 * mechanic_eval stands in for any tool: its handler is swapped for one that echoes the state it was given.
 */
vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ player: { findUnique: vi.fn() }, councilMember: { findUnique: vi.fn() } }))
vi.mock('@/lib/db', () => ({ db: dbm }))
vi.mock('@/lib/board/pipeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/board/pipeline')>()),
  evaluateMechanic: async (name: string, state: Record<string, unknown>) => name === 'echo'
    ? { result: { echoed: state }, error: null }
    : { result: null, error: `no mechanic at canon/mechanics/${name}.yaml` },
}))

import { POST } from '@/app/api/mcp/route'
import { serverVersion } from '@/lib/mcp/tool-catalog'

const call = async (args: Record<string, unknown>) => (await (await POST({
  nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: 'Bearer menu' }),
  json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'mechanic_eval', arguments: args } }),
} as never)).json()).result as { content: { type: string; text: string }[]; isError: boolean }

beforeEach(() => {
  vi.stubEnv('COUNCIL_MENU_TOKEN', 'menu')
  vi.stubEnv('MCP_OAUTH_SECRET', 'test-oauth-secret-16-chars')
})

describe('a stale chat calling any tool', () => {
  it('has an object field sent as JSON text read as the object, and is told its list is stale', async () => {
    const r = await call({ mechanic: 'echo', state: '{"warmth":3}' })
    expect(r.isError).toBe(false)
    const answer = JSON.parse(r.content[0].text)
    expect(answer.echoed).toEqual({ warmth: 3 })
    expect(answer.staleToolList).toEqual({ readAsJson: ['state'], serverVersion: serverVersion(),
      recovery: expect.stringContaining('Reconnect the Council Board connector') })
  })

  it('answers a current chat as before, with no stale note', async () => {
    const r = await call({ mechanic: 'echo', state: { warmth: 3 } })
    expect(JSON.parse(r.content[0].text)).toEqual({ echoed: { warmth: 3 } })
  })

  it('passes text that is not the shape on unchanged, and a refusal that follows names the field and the recovery', async () => {
    const worked = await call({ mechanic: 'echo', state: 'warm' })
    expect(worked.isError).toBe(false)
    expect(worked.content).toHaveLength(1)
    const refused = await call({ mechanic: 'nope', state: 'warm' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('no mechanic at canon/mechanics/nope.yaml')
    expect(refused.content[0].text).toContain('state came as text, and the server takes an object')
    expect(refused.content[0].text).toContain(`older than the server's (version ${serverVersion()})`)
  })

  it('leaves a refusal alone when no field came as text', async () => {
    const r = await call({ mechanic: 'nope', state: {} })
    expect(r.content[0].text).not.toContain('Reconnect')
  })
})
