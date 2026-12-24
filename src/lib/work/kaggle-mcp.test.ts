import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { kaggleGrant, kaggleReceive, kaggleTool } from './kaggle-mcp'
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

describe('GPU path, receive', () => {
  it('refuses a GPU recipe until its text digest is reviewed', async () => {
    const text = 'print(1)'
    const args = { tool: 'save_notebook', arguments: { request: { enable_gpu: true, text } } }
    const { db } = store()
    await enable(db, 'save_notebook')
    const f = transport()
    await expect(kaggleTool(who, 'kaggle_call_tool', args, env, f, db)).rejects.toThrow('gpu_recipe_not_reviewed')
    expect(f).not.toHaveBeenCalled()
    const ok = { ...env, KAGGLE_MCP_GPU_RECIPE_SHA256: createHash('sha256').update(text).digest('hex') } as NodeJS.ProcessEnv
    await kaggleTool(who, 'kaggle_call_tool', args, ok, transport(), db)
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
