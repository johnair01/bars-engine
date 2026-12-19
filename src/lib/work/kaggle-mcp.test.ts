import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { acceleratorReviewed, kaggleGrant, kaggleReceive, kaggleTool } from './kaggle-mcp'
import type { AuditStore } from './capability-profile'

const who = { via: 'oauth', scope: 'council', playerId: 'owner', clientId: 'client' }
const env = { KAGGLE_MCP_ENABLED: '1', KAGGLE_API_TOKEN: 'test-token-secret', KAGGLE_MCP_PLAYER_ID: 'owner',
  KAGGLE_MCP_CLIENT_SHA256: createHash('sha256').update('client').digest('hex'), KAGGLE_MCP_ALLOWED_TOOLS: 'ignored_after_runtime_profiles' } as unknown as NodeJS.ProcessEnv
function store() {
  const rows: { actorAdminId: string; action: string; targetType: string; targetId: string; payloadJson: string | null; createdAt: Date }[] = []
  let t = 0
  const db: AuditStore = { auditLog: {
    create: async ({ data }) => { rows.push({ ...data, createdAt: new Date(++t * 1000) }) },
    findMany: async ({ where, orderBy }) => rows.filter(r => r.targetType === where.targetType && (!where.action || where.action.in.includes(r.action)))
      .sort((a, b) => (orderBy.createdAt === 'asc' ? 1 : -1) * (a.createdAt.getTime() - b.createdAt.getTime())),
  } }
  return { db, rows }
}
const enable = (db: AuditStore, tool: string, mode = 'read') => kaggleTool(who, 'kaggle_profile', { action: 'enable', tool, mode, reason: 'test' }, env, undefined, db)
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
    expect(kaggleGrant({ ...who, clientId: 'other' }, env)).toBe(true)
    expect(kaggleGrant({ ...who, playerId: 'other' }, env)).toBe(false)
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
  it('invokes an enabled tool and redacts credential', async () => {
    const { db } = store()
    await enable(db, 'example_read')
    const result = await kaggleTool(who, 'kaggle_call_tool', { tool: 'example_read', arguments: {} }, env, transport(), db)
    expect(JSON.stringify(result)).toContain('[redacted]')
    expect(JSON.stringify(result)).not.toContain(env.KAGGLE_API_TOKEN)
  })
  it('refuses an unenabled operation before contacting upstream, names the fix and audits it', async () => {
    const { db, rows } = store()
    const f = transport()
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'other', arguments: {} }, env, f, db)).rejects.toThrow('kaggle_profile')
    expect(f).not.toHaveBeenCalled()
    expect(rows.map(r => r.action)).toEqual(['refuse'])
    expect(rows[0].targetId).toBe('kaggle:other')
  })
  it('does not honour the deployment env list any more', async () => {
    const { db } = store()
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'ignored_after_runtime_profiles', arguments: {} }, env, transport(), db)).rejects.toThrow('not enabled')
  })
  it('revokes without a redeploy and audits each change', async () => {
    const { db, rows } = store()
    await enable(db, 'example_read')
    await kaggleTool(who, 'kaggle_profile', { action: 'revoke', tool: 'example_read', reason: 'done' }, env, undefined, db)
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'example_read', arguments: {} }, env, transport(), db)).rejects.toThrow('not enabled')
    expect(rows.map(r => r.action)).toEqual(['enable', 'revoke', 'refuse'])
    expect(rows[0].actorAdminId).toBe('owner')
    expect(await kaggleTool(who, 'kaggle_profile', { action: 'list' }, env, undefined, db)).toEqual({ operations: [] })
  })
  it('keeps state-changing operations explicit', async () => {
    const { db } = store()
    await expect(kaggleTool(who, 'kaggle_profile', { action: 'enable', tool: 'run_notebook', reason: 'x' }, env, undefined, db)).rejects.toThrow('mode')
    await enable(db, 'run_notebook', 'write')
    const f = transport()
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'run_notebook', arguments: {} }, env, f, db)).rejects.toThrow('state-change')
    expect(f).not.toHaveBeenCalled()
    await expect(kaggleTool(who, 'kaggle_call_tool', { tool: 'run_notebook', arguments: {}, confirm: 'state-change' }, env, transport(), db)).resolves.toBeTruthy()
  })
  it('requires a reason and never stores the credential', async () => {
    const { db, rows } = store()
    await expect(kaggleTool(who, 'kaggle_profile', { action: 'enable', tool: 'a', mode: 'read' }, env, undefined, db)).rejects.toThrow('reason')
    await enable(db, 'a')
    expect(JSON.stringify(rows)).not.toContain(env.KAGGLE_API_TOKEN)
  })
  it('does not contact upstream or the profile for an unauthorized agent', async () => {
    const { db, rows } = store()
    const f = transport()
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_list_tools', {}, env, f, db)).rejects.toThrow('grant required')
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_profile', { action: 'enable', tool: 'a', mode: 'read', reason: 'x' }, env, undefined, db)).rejects.toThrow('grant required')
    expect(f).not.toHaveBeenCalled()
    expect(rows).toEqual([])
  })
})


describe('typed refusal', () => {
  it('names the reason in the refusal the caller reads', async () => {
    await expect(kaggleTool({ ...who, playerId: 'someone' }, 'kaggle_list_tools', {}, env, transport())).rejects.toThrow('Kaggle grant required: player_not_steward')
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_list_tools', {}, env, transport())).rejects.toThrow('Kaggle grant required: not_oauth')
  })
})

describe('reviewed GPU path', () => {
  const text = 'print(1)'
  const reviewed = { ...env, KAGGLE_MCP_GPU_RECIPE_SHA256: createHash('sha256').update(text).digest('hex') } as NodeJS.ProcessEnv
  it('lets a CPU request through and holds an unreviewed accelerator request', () => {
    expect(acceleratorReviewed({ request: { enable_gpu: false, text } }, env)).toBe(true)
    expect(acceleratorReviewed({ request: { accelerator: 'none', text } }, env)).toBe(true)
    expect(acceleratorReviewed({ request: { enable_gpu: true, text } }, env)).toBe(false)
    expect(acceleratorReviewed({ request: { accelerator: 'NvidiaTeslaT4' } }, reviewed)).toBe(false)
    expect(acceleratorReviewed({ request: { enable_gpu: true, text } }, reviewed)).toBe(true)
    expect(acceleratorReviewed({ request: { enable_gpu: true, text: 'print(2)' } }, reviewed)).toBe(false)
  })
  it('refuses before contacting upstream', async () => {
    const { db } = store()
    await enable(db, 'save_notebook', 'write')
    const f = transport()
    const call = { tool: 'save_notebook', arguments: { request: { enable_gpu: true, text } }, confirm: 'state-change' }
    await expect(kaggleTool(who, 'kaggle_call_tool', call, env, f, db)).rejects.toThrow('gpu_recipe_not_reviewed')
    expect(f).not.toHaveBeenCalled()
    await expect(kaggleTool(who, 'kaggle_call_tool', call, reviewed, transport(), db)).resolves.toBeTruthy()
  })
})

describe('server-side receive', () => {
  const bytes = Buffer.from('hello')
  const sha = createHash('sha256').update(bytes).digest('hex')
  const get = () => vi.fn(async () => new Response(bytes, { headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch
  const deps = () => ({ store: vi.fn(async () => ({ picture: { sha, size: 5, url: 'u' } })), read: vi.fn(async () => ({ bytes })) })
  it('fetches, verifies, stores and reads back', async () => {
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: sha }, deps(), get())).resolves.toMatchObject({ sha })
    await expect(kaggleReceive({ url: 'https://www.kaggleusercontent.com/x', sha256: sha.toUpperCase() }, deps(), get())).resolves.toMatchObject({ sha })
  })
  it('refuses a wrong digest, a foreign host and a failed readback', async () => {
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: '0'.repeat(64) }, deps(), get())).rejects.toThrow('Receive sha256 mismatch')
    for (const url of ['https://evil.example/x', 'https://lh3.googleusercontent.com/x', 'http://storage.googleapis.com/x', 'https://storage.googleapis.com:8443/x'])
      await expect(kaggleReceive({ url, sha256: sha }, deps(), get())).rejects.toThrow('Receive host not allowed')
    await expect(kaggleReceive({ url: 'not a url', sha256: sha }, deps(), get())).rejects.toThrow('Receive request invalid')
    await expect(kaggleReceive({ url: 'https://storage.googleapis.com/x', sha256: sha }, { ...deps(), read: async () => null }, get())).rejects.toThrow('readback')
  })
  it('is gated by the same grant and needs its store', async () => {
    const args = { url: 'https://storage.googleapis.com/x', sha256: sha }
    await expect(kaggleTool({ via: 'council-token' }, 'kaggle_receive', args, env, get(), undefined, deps())).rejects.toThrow('not_oauth')
    await expect(kaggleTool(who, 'kaggle_receive', args, env, get())).rejects.toThrow('Receive unavailable')
    await expect(kaggleTool(who, 'kaggle_receive', args, env, get(), undefined, deps())).resolves.toMatchObject({ sha })
  })
})
