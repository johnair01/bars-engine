import { createHash } from 'node:crypto'

type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Rpc = { jsonrpc: string; id?: number; result?: unknown; error?: unknown }
const URL = 'https://www.kaggle.com/mcp'
const MAX_BYTES = 2 * 1024 * 1024

export function kaggleGrant(who: Principal, env = process.env): boolean {
  if (env.KAGGLE_MCP_ENABLED !== '1' || !env.KAGGLE_API_TOKEN || who.via !== 'oauth' ||
      who.scope !== 'council' || !who.playerId || !who.clientId) return false
  return who.playerId === (env.KAGGLE_MCP_PLAYER_ID || env.BOX_EXECUTION_PLAYER_ID) &&
    (env.KAGGLE_MCP_CLIENT_SHA256 || env.BOX_EXECUTION_CLIENT_SHA256 || '').split(',').includes(createHash('sha256').update(who.clientId).digest('hex'))
}

export const KAGGLE_TOOLS = [
  { name: 'kaggle_list_tools', description: 'Discover official Kaggle MCP tools using the server-side credential. No notebook is started.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'kaggle_call_tool', description: 'Invoke an explicitly enabled official Kaggle MCP tool. Discover its exact name and arguments first.',
    inputSchema: { type: 'object', properties: { tool: { type: 'string' }, arguments: { type: 'object', additionalProperties: true } }, required: ['tool', 'arguments'], additionalProperties: false },
    annotations: { readOnlyHint: false, openWorldHint: true } },
]


/** Exact inherited specimen, not a general Python analyzer or player move receipt.
 * Council: mcp-deterministic-remediation-build-to-last-118-001.
 * Protect the existing notebook by either documented request selector.
 */
export function assertComposableBvhAdmission(args: Record<string, unknown>) {
  if (args.tool !== 'save_notebook') return
  const outer = args.arguments as Record<string, unknown> | undefined
  const r = outer?.request as Record<string, unknown> | undefined
  if (!r || typeof r !== 'object') return
  const ids = [r.id, r.idNullable]
  const slugs = [r.slug, r.slugNullable]
  const target = ids.some(x => String(x) === '152224327') ||
    slugs.some(x => typeof x === 'string' && /(^|\/)composable-foundry-001\/?$/.test(x))
  if (!target) return
  const deny = () => { throw new Error('inherited_constraint_conflict: composable BVH requires qualified source and recipe') }
  // Do not accept competing aliases or a different target.
  if (ids.some(x => x != null && x !== 0 && x !== 152224327) ||
      slugs.some(x => x != null && x !== '' && !['composable-foundry-001','wendellbritt/composable-foundry-001'].includes(String(x)))) deny()
  const script = r.text ?? r.textNullable
  if (typeof script !== 'string' || (r.text != null && r.textNullable != null && r.text !== r.textNullable)) return deny()
  const match = /^SOURCE_B64 = '([A-Za-z0-9+/=]+)'\n/.exec(script)
  if (!match) return deny()
  const bytes = Buffer.from(match[1], 'base64')
  const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex')
  if (bytes.toString('base64') !== match[1] || digest(bytes) !== 'bf981ba6db94bc6b23e1bfb75f610863733c231e892ee4825dc5027ee68f7cbb') deny()
  const template = script.replace(match[1], '__FOUNDRY_SOURCE_BASE64__')
  if (digest(template) !== 'ce94b943d866a7bd6074751d318619a3e9a3248e37049fafad3dc8bab3c4aff7') deny()
  if (r.enableGpu === true || r.enableGpuNullable === true || r.enableTpu === true || r.enableTpuNullable === true) deny()
}

export async function kaggleTool(who: Principal, name: string, args: Record<string, unknown>, env = process.env, request = fetch): Promise<unknown> {
  if (!kaggleGrant(who, env)) throw new Error('Kaggle grant required')
  assertComposableBvhAdmission(args)
  const token = env.KAGGLE_API_TOKEN!
  const scrub = (v: unknown): unknown => JSON.parse(JSON.stringify(v).split(token).join('[redacted]'))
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
  if (name !== 'kaggle_call_tool' || typeof args.tool !== 'string' || !args.arguments ||
      typeof args.arguments !== 'object' || Array.isArray(args.arguments) ||
      Object.keys(args).some(k => !['tool', 'arguments'].includes(k))) throw new Error('Invalid Kaggle request')
  if (!(env.KAGGLE_MCP_ALLOWED_TOOLS || '').split(',').includes(args.tool)) throw new Error('Kaggle tool not enabled')
  if (JSON.stringify(args.arguments).length > MAX_BYTES) throw new Error('Kaggle request exceeds limit')
  return rpc('tools/call', { name: args.tool, arguments: args.arguments })
}
