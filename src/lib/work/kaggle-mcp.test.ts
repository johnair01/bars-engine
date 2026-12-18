import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { kaggleAccess, kaggleGrant, kaggleReceive, kaggleTool } from './kaggle-mcp'

const who = { via: 'oauth', scope: 'council', playerId: 'owner', clientId: 'client' }
const env = { KAGGLE_MCP_ENABLED: '1', KAGGLE_API_TOKEN: 'test-token-secret', KAGGLE_MCP_PLAYER_ID: 'owner',
  KAGGLE_MCP_CLIENT_SHA256: createHash('sha256').update('client').digest('hex'), KAGGLE_MCP_ALLOWED_TOOLS: 'example_read' } as unknown as NodeJS.ProcessEnv
function transport(sse = false) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token-secret')
    if (body.method !== 'initialize') expect(new Headers(init?.headers).get('mcp-session-id')).toBe('session')
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 })
    const result = body.method === 'initialize' ? { protocolVersion: '2025-03-26' } :
      body.method === 'tools/list' ? { tools: [{ name: 'example_read' }] } :
      { content: [{ type: 'text', text: 'test-token-secret' }] }
    const json = JSON.stringify({ jsonrpc: '2.0', id: body.id, result })
    return new Response(sse ? 'event: message\ndata: ' + json + '\n\n' : json, {
      headers: { 'content-type': sse ? 'text/event-stream' : 'application/json', 'mcp-session-id': 'session' },
    })
  })
}
describe('Kaggle MCP', () => {
  it('denies absent or mismatched identity', () => {
    expect(kaggleGrant(who, env)).toBe(true)
    expect(kaggleGrant({ ...who, clientId: 'other' }, env)).toBe(false)
    expect(kaggleGrant({ ...who, scope: 'read' }, env)).toBe(false)
    expect(kaggleGrant({ via: 'council-token' }, env)).toBe(false)
  })
  it('discovers tools via JSON', async () => {
    const f = transport()
    expect(await kaggleTool(who, 'kaggle_list_tools', {}, env, f)).toEqual({ tools: [{ name: 'example_read' }] })
    expect(f).toHaveBeenCalledTimes(3)
  })
  it('discovers tools via SSE', async () => {
    expect(await kaggleTool(who, 'kaggle_list_tools', {}, env, transport(true))).toEqual({ tools: [{ name: 'example_read' }] })
  })
  it('invokes allowed tool and redacts credential', async () => {
    const result = await kaggleTool(who, 'kaggle_call_tool', { tool: 'example_read', arguments: {} }, env, transport())
    expect(JSON.stringify(result)).toContain('[redacted]')
    expect(JSON.stringify(result)).not.toContain(env.KAGGLE_API_TOKEN)
  })
  it('refuses unapproved operations', async () => {
    const f = transport()
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'other', arguments: {} }, env, f)).rejects.toThrow('not enabled')
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('does not contact upstream for unauthorized agent', async () => {
    const f = transport()
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_list_tools', {}, env, f)).rejects.toThrow('kaggle_refused:oauth_required')
    expect(f).not.toHaveBeenCalled()
  })
})

describe('typed refusals, GPU path, receive', () => {
  it('types each refusal and reads the board credential from KAGGLE_KEY', () => {
    expect(kaggleAccess(who, {} as NodeJS.ProcessEnv)).toEqual({ refusal: 'kaggle_disabled' })
    expect(kaggleAccess({ via: 'council-token' }, env)).toEqual({ refusal: 'oauth_required' })
    expect(kaggleAccess({ ...who, scope: 'read' }, env)).toEqual({ refusal: 'council_scope_required' })
    expect(kaggleAccess({ ...who, playerId: 'someone' }, env)).toEqual({ refusal: 'no_grant' })
    expect(kaggleAccess(who, { ...env, KAGGLE_API_TOKEN: '' } as NodeJS.ProcessEnv)).toEqual({ refusal: 'no_credential' })
    expect(kaggleAccess(who, { ...env, KAGGLE_API_TOKEN: '', KAGGLE_KEY: 'k' } as NodeJS.ProcessEnv)).toEqual({ mode: 'admin', token: 'k' })
  })
  it('refuses a GPU recipe until its text digest is reviewed', async () => {
    const text = 'print(1)'
    const args = { tool: 'save_notebook', arguments: { request: { enable_gpu: true, text } } }
    const base = { ...env, KAGGLE_MCP_ALLOWED_TOOLS: 'save_notebook' } as NodeJS.ProcessEnv
    const f = transport()
    await expect(kaggleTool(who, 'kaggle_call_tool', args, base, f)).rejects.toThrow('gpu_recipe_not_reviewed')
    const ok = { ...base, KAGGLE_MCP_GPU_RECIPE_SHA256: createHash('sha256').update(text).digest('hex') } as NodeJS.ProcessEnv
    await kaggleTool(who, 'kaggle_call_tool', args, ok, transport())
  })
  it('receives, verifies sha256 and reads back', async () => {
    const bytes = Buffer.from('hello')
    const sha = createHash('sha256').update(bytes).digest('hex')
    const get = vi.fn(async () => new Response(bytes, { headers: { 'content-type': 'image/png' } }))
    const deps = { store: vi.fn(async () => ({ picture: { sha, size: 5, url: 'u' } })), read: vi.fn(async () => ({ bytes })) }
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: sha }, deps, get as never)).resolves.toMatchObject({ sha })
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: '0'.repeat(64) }, deps, get as never)).rejects.toThrow('sha256 mismatch')
    await expect(kaggleReceive({ url: 'https://evil.example/x', sha256: sha }, deps, get as never)).rejects.toThrow('host not allowed')
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: sha }, { ...deps, read: async () => null }, get as never)).rejects.toThrow('readback')
  })
})
