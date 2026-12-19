import { grantRefusal } from './capability-view'
import { authorizeOperation, changeProfile, type AuditStore } from './capability-profile'

type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Rpc = { jsonrpc: string; id?: number; result?: unknown; error?: unknown }
const URL = 'https://www.kaggle.com/mcp'
const MAX_BYTES = 2 * 1024 * 1024

/** Calls that produce notebook output must say what the output is for. Quota, status, info and cancel calls are exempt. */
export const KAGGLE_USES = ['concept art', 'motion/3d', 'data', 'code'] as const
export const KAGGLE_OUTPUT_TOOLS = ['save_notebook', 'list_notebook_session_output', 'download_notebook_output'] as const
export function declaredUseRefusal(tool: string, use: unknown): string | null {
  if (!(KAGGLE_OUTPUT_TOOLS as readonly string[]).includes(tool)) return null
  if (typeof use === 'string' && (KAGGLE_USES as readonly string[]).includes(use)) return null
  return 'Kaggle declared use required: ' + tool + ' needs use: one of ' + KAGGLE_USES.join(', ')
}

/** The steward gate: an OAuth read-write session signed in as the steward player, through any client. See grantRefusal. */
export function kaggleGrant(who: Principal, env = process.env): boolean {
  return grantRefusal(who, env) === null
}

export const KAGGLE_TOOLS = [
  { name: 'kaggle_list_tools', description: 'Discover official Kaggle MCP tools using the server-side credential. No notebook is started.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'kaggle_call_tool', description: 'Invoke an official Kaggle MCP tool a steward has enabled (kaggle_profile). Write-mode tools need confirm:"state-change". Discover its exact name and arguments first.',
    inputSchema: { type: 'object', properties: { tool: { type: 'string' }, arguments: { type: 'object', additionalProperties: true }, confirm: { type: 'string', enum: ['state-change'] }, use: { type: 'string', enum: [...KAGGLE_USES], description: 'Declared use, required for save_notebook, list_notebook_session_output and download_notebook_output.' } }, required: ['tool', 'arguments'], additionalProperties: false },
    annotations: { readOnlyHint: false, openWorldHint: true } },
  { name: 'kaggle_profile', description: 'Steward only: list, enable or revoke a Kaggle operation at runtime. Every change is audited.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'enable', 'revoke'] }, tool: { type: 'string' }, mode: { type: 'string', enum: ['read', 'write'] }, reason: { type: 'string' } }, required: ['action'], additionalProperties: false },
    annotations: { readOnlyHint: false } },
]

export async function kaggleTool(who: Principal, name: string, args: Record<string, unknown>, env = process.env, request = fetch, db?: AuditStore): Promise<unknown> {
  if (!kaggleGrant(who, env)) throw new Error('Kaggle grant required')
  if (name === 'kaggle_profile') {
    if (!db) throw new Error('Profile store unavailable')
    return changeProfile(db, 'kaggle', who.playerId!, args)
  }
  const token = env.KAGGLE_API_TOKEN!
  const scrub = (v: unknown): unknown => JSON.parse(JSON.stringify(v).split(token).join('[redacted]'))
  if (name !== 'kaggle_list_tools') {
    if (name !== 'kaggle_call_tool' || typeof args.tool !== 'string' || !args.arguments ||
        typeof args.arguments !== 'object' || Array.isArray(args.arguments) ||
        Object.keys(args).some(k => !['tool', 'arguments', 'confirm', 'use'].includes(k))) throw new Error('Invalid Kaggle request')
    const refusal = declaredUseRefusal(args.tool, args.use)
    if (refusal) throw new Error(refusal)
    if (!db) throw new Error('Profile store unavailable')
    await authorizeOperation(db, 'kaggle', who.playerId!, args.tool, args.confirm)
    if (JSON.stringify(args.arguments).length > MAX_BYTES) throw new Error('Kaggle request exceeds limit')
  }
  let session = '', protocol = '2025-03-26', id = 0
  async function rpc(method: string, params: Record<string, unknown>, notification = false): Promise<unknown> {
    const requestId = ++id
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': protocol,
    }
    if (session) headers['Mcp-Session-Id'] = session
    const response = await request(URL, {
      method: 'POST', headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000),
      body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id: requestId }), method, params }),
    })
    if (!response.ok) throw new Error('Kaggle HTTP ' + response.status)
    session = response.headers.get('mcp-session-id') || session
    if (notification) { await response.body?.cancel(); return null }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Empty Kaggle response')
    const decoder = new TextDecoder()
    let body = '', bytes = 0
    const sse = (response.headers.get('content-type') || '').includes('text/event-stream')
    function parse(raw: string): Rpc | null {
      try { const value = JSON.parse(raw) as Rpc; return value.id === requestId ? value : null } catch { return null }
    }
    let result: Rpc | null = null
    try {
      while (!result) {
        const chunk = await reader.read()
        if (chunk.done) { body += decoder.decode(); break }
        bytes += chunk.value.byteLength
        if (bytes > MAX_BYTES) throw new Error('Kaggle response exceeds limit')
        body += decoder.decode(chunk.value, { stream: true })
        if (sse) {
          const events = body.split(/\r?\n\r?\n/)
          body = events.pop() || ''
          for (const event of events) {
            const data = event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n')
            result = parse(data)
            if (result) break
          }
        }
      }
      if (!result && !sse) result = parse(body)
      if (!result || result.error || !('result' in result)) throw new Error('Kaggle RPC rejected: ' + method)
      return scrub(result.result)
    } finally { await reader.cancel().catch(() => {}) }
  }
  const initialized = await rpc('initialize', { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'council-kaggle', version: '0.1.0' } }) as { protocolVersion?: string }
  if (initialized.protocolVersion) protocol = initialized.protocolVersion
  await rpc('notifications/initialized', {}, true)
  if (name === 'kaggle_list_tools') {
    if (Object.keys(args).length) throw new Error('No arguments expected')
    const tools: unknown[] = []
    let cursor: string | undefined
    for (let page = 0; page < 10; page++) {
      const result = await rpc('tools/list', cursor ? { cursor } : {}) as { tools?: unknown[]; nextCursor?: string }
      if (!Array.isArray(result.tools)) throw new Error('Invalid Kaggle tool list')
      tools.push(...result.tools)
      cursor = result.nextCursor
      if (!cursor) return { tools }
    }
    return { tools, nextCursor: cursor, truncated: true }
  }
  return rpc('tools/call', { name: args.tool as string, arguments: args.arguments as Record<string, unknown> })
}
