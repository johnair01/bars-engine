import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { kaggleGrant, kaggleTool } from './kaggle-mcp'

const who = { via: 'oauth', scope: 'council', playerId: 'owner', clientId: 'client' }
const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', KAGGLE_MCP_ENABLED: '1', KAGGLE_API_TOKEN: 'test-token-secret', KAGGLE_MCP_PLAYER_ID: 'owner',
  KAGGLE_MCP_CLIENT_SHA256: createHash('sha256').update('client').digest('hex'), KAGGLE_MCP_ALLOWED_TOOLS: 'example_read' }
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
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_list_tools', {}, env, f)).rejects.toThrow('grant required')
    expect(f).not.toHaveBeenCalled()
  })
})
