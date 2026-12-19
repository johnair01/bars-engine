import { createHash } from 'node:crypto'
import { grantRefusal } from './capability-view'
import { authorizeOperation, changeProfile, type AuditStore } from './capability-profile'

type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Rpc = { jsonrpc: string; id?: number; result?: unknown; error?: unknown }
const KAGGLE_URL = 'https://www.kaggle.com/mcp'
const MAX_BYTES = 2 * 1024 * 1024

/** The steward gate: an OAuth read-write session signed in as the steward player, through any client. See grantRefusal. */
export function kaggleGrant(who: Principal, env = process.env): boolean {
  return grantRefusal(who, env) === null
}

const sha256Hex = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

/** Reviewed GPU path: a request that asks for a GPU, TPU or other accelerator runs only when every notebook text in it is reviewed. */
const ACCELERATOR_OFF = /^(none|false|0|no|cpu)?$/i
function asksForAccelerator(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  return Object.entries(v as Record<string, unknown>).some(([k, x]) =>
    (/gpu|accelerator|tpu/i.test(k) && x !== null && x !== undefined && typeof x !== 'object' && !ACCELERATOR_OFF.test(String(x))) || asksForAccelerator(x))
}
function notebookTexts(v: unknown): string[] {
  if (!v || typeof v !== 'object') return []
  return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => k === 'text' && typeof x === 'string' ? [x] : notebookTexts(x))
}
export function acceleratorReviewed(args: unknown, env: Record<string, string | undefined> = process.env): boolean {
  if (!asksForAccelerator(args)) return true
  const reviewed = (env.KAGGLE_MCP_GPU_RECIPE_SHA256 || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)
  const texts = notebookTexts(args)
  return texts.length > 0 && texts.every(t => reviewed.includes(sha256Hex(t)))
}

/**
 * Hosts a Kaggle output URL may point at: Kaggle's own hosts and the storage host its signed URLs use.
 * googleusercontent.com is left out because it also serves other people's Drive files.
 */
const RECEIVE_HOSTS = [/(^|\.)kaggle\.com$/, /(^|\.)kaggleusercontent\.com$/, /^storage\.googleapis\.com$/]
const RECEIVE_MAX = 3 * 1024 * 1024
const RECEIVE_ARGS = ['url', 'sha256', 'type', 'round', 'maker']
type Stored = { sha: string; size: number; url: string }
export type ReceiveDeps = {
  store: (i: { data: string; type?: string; round?: string; maker?: string }) => Promise<{ picture?: Stored; error?: string }>
  read: (sha: string) => Promise<{ bytes: Uint8Array } | null>
}

/** Server-side receive: fetch one output file, verify its sha256, store it, read it back. Closes gm-kaggle-egress-cleanup-034. */
export async function kaggleReceive(args: Record<string, unknown>, deps: ReceiveDeps, request: typeof fetch = fetch): Promise<Stored> {
  const want = typeof args.sha256 === 'string' ? args.sha256.toLowerCase() : ''
  if (typeof args.url !== 'string' || !/^[0-9a-f]{64}$/.test(want) || Object.keys(args).some(k => !RECEIVE_ARGS.includes(k))) throw new Error('Receive request invalid')
  let u: URL
  try { u = new URL(args.url) } catch { throw new Error('Receive request invalid') }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !RECEIVE_HOSTS.some(r => r.test(u.hostname))) throw new Error('Receive host not allowed')
  const res = await request(u, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000) })
  if (!res.ok || !res.body) throw new Error('Receive HTTP ' + res.status)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const c = await reader.read()
      if (c.done) break
      size += c.value.byteLength
      if (size > RECEIVE_MAX) throw new Error('Receive exceeds limit')
      chunks.push(c.value)
    }
  } finally { await reader.cancel().catch(() => {}) }
  const bytes = Buffer.concat(chunks)
  if (sha256Hex(bytes) !== want) throw new Error('Receive sha256 mismatch')
  const type = (typeof args.type === 'string' && args.type) || res.headers.get('content-type')?.split(';')[0] || undefined
  const stored = await deps.store({ data: bytes.toString('base64'), type,
    round: typeof args.round === 'string' ? args.round : undefined, maker: typeof args.maker === 'string' ? args.maker : 'kaggle-receive' })
  if (!stored.picture) throw new Error('Receive store refused')
  const back = await deps.read(stored.picture.sha)
  if (!back || sha256Hex(back.bytes) !== want) throw new Error('Receive readback mismatch')
  return stored.picture
}

/** Error messages safe to hand back to the caller as they are. */
export const KAGGLE_PLAIN_ERROR = /^(Kaggle grant required: \w+|gpu_recipe_not_reviewed|Receive [\w ]+)$/

export const KAGGLE_TOOLS = [
  { name: 'kaggle_list_tools', description: 'Discover official Kaggle MCP tools using the server-side credential. No notebook is started.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'kaggle_call_tool', description: 'Invoke an official Kaggle MCP tool a steward has enabled (kaggle_profile). Write-mode tools need confirm:"state-change". Discover its exact name and arguments first.',
    inputSchema: { type: 'object', properties: { tool: { type: 'string' }, arguments: { type: 'object', additionalProperties: true }, confirm: { type: 'string', enum: ['state-change'] } }, required: ['tool', 'arguments'], additionalProperties: false },
    annotations: { readOnlyHint: false, openWorldHint: true } },
  { name: 'kaggle_profile', description: 'Steward only: list, enable or revoke a Kaggle operation at runtime. Every change is audited.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'enable', 'revoke'] }, tool: { type: 'string' }, mode: { type: 'string', enum: ['read', 'write'] }, reason: { type: 'string' } }, required: ['action'], additionalProperties: false },
    annotations: { readOnlyHint: false } },
  { name: 'kaggle_receive', description: 'Fetch one Kaggle output file from its signed URL on the server, check it against the sha256 you give, store it as a board picture and read it back. Images under 3 MB.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' }, sha256: { type: 'string', description: 'The digest the kernel reported for the file.' }, type: { type: 'string' }, round: { type: 'string' }, maker: { type: 'string' } }, required: ['url', 'sha256'], additionalProperties: false },
    annotations: { readOnlyHint: false, openWorldHint: true } },
]

export async function kaggleTool(who: Principal, name: string, args: Record<string, unknown>, env = process.env, request: typeof fetch = fetch, db?: AuditStore, receive?: ReceiveDeps): Promise<unknown> {
  const refusal = grantRefusal(who, env)
  if (refusal) throw new Error('Kaggle grant required: ' + refusal)
  if (name === 'kaggle_profile') {
    if (!db) throw new Error('Profile store unavailable')
    return changeProfile(db, 'kaggle', who.playerId!, args)
  }
  if (name === 'kaggle_receive') {
    if (!receive) throw new Error('Receive unavailable')
    return kaggleReceive(args, receive, request)
  }
  const token = env.KAGGLE_API_TOKEN!
  const scrub = (v: unknown): unknown => JSON.parse(JSON.stringify(v).split(token).join('[redacted]'))
  if (name !== 'kaggle_list_tools') {
    if (name !== 'kaggle_call_tool' || typeof args.tool !== 'string' || !args.arguments ||
        typeof args.arguments !== 'object' || Array.isArray(args.arguments) ||
        Object.keys(args).some(k => !['tool', 'arguments', 'confirm'].includes(k))) throw new Error('Invalid Kaggle request')
    if (!db) throw new Error('Profile store unavailable')
    await authorizeOperation(db, 'kaggle', who.playerId!, args.tool, args.confirm)
    if (JSON.stringify(args.arguments).length > MAX_BYTES) throw new Error('Kaggle request exceeds limit')
    if (!acceleratorReviewed(args.arguments, env)) throw new Error('gpu_recipe_not_reviewed')
  }
  let session = '', protocol = '2025-03-26', id = 0
  async function rpc(method: string, params: Record<string, unknown>, notification = false): Promise<unknown> {
    const requestId = ++id
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': protocol,
    }
    if (session) headers['Mcp-Session-Id'] = session
    const response = await request(KAGGLE_URL, {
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
