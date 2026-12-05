/**
 * Context Foundry 019B: an isolated, opt-in measurement harness for the Council MCP gateway.
 *
 * It wraps one JSON-RPC call at the HTTP boundary: it serializes the request body, hands the route a real Request,
 * reads the real response text, and records UTF-8 byte counts, method, tool, effective profile, status, latency and
 * the advertised tool count. A call without a run ID records nothing. It keeps no request or response text, no query
 * text, and no credentials: only numbers, names and the profile. Model token counts are never measured here, and the
 * receipt says so. The gateway route itself is unchanged.
 */
import { NextRequest } from 'next/server'

export type Profile = 'full' | 'compact'
export type Handler = (req: NextRequest) => Promise<Response>

export interface Receipt {
  runId: string
  seq: number
  method: string
  tool: string | null
  profile: Profile
  status: number
  rpcError: number | null
  toolError: boolean | null
  latencyMs: number
  requestBytes: number
  responseBytes: number
  manifestCount: number | null
}

export interface Totals { calls: number; failures: number; requestBytes: number; responseBytes: number; latencyMs: number }

const RUN_ID = /^[a-z0-9][a-z0-9-]{7,63}$/
const runs = new Map<string, Receipt[]>()
const utf8 = (s: string) => new TextEncoder().encode(s).length

export function startRun(runId: string): void {
  if (!RUN_ID.test(runId)) throw new Error('a run ID is 8 to 64 lowercase letters, digits or hyphens')
  if (runs.has(runId)) throw new Error(`run ${runId} already exists`)
  runs.set(runId, [])
}

export function endRun(runId: string): Receipt[] {
  const receipts = runs.get(runId) ?? []
  runs.delete(runId)
  return receipts
}

export function totals(receipts: Receipt[]): Totals {
  return receipts.reduce<Totals>((t, r) => ({
    calls: t.calls + 1,
    failures: t.failures + (r.rpcError !== null || r.toolError === true || r.status >= 400 ? 1 : 0),
    requestBytes: t.requestBytes + r.requestBytes,
    responseBytes: t.responseBytes + r.responseBytes,
    latencyMs: t.latencyMs + r.latencyMs,
  }), { calls: 0, failures: 0, requestBytes: 0, responseBytes: 0, latencyMs: 0 })
}

/** Send one JSON-RPC message through `handler`. With no `runId` nothing is recorded (opt-out). */
export async function measuredCall(
  handler: Handler,
  opts: { runId?: string; profile: Profile; token: string; message: Record<string, unknown>; base?: string },
): Promise<{ response: Response; text: string; receipt: Receipt | null }> {
  const body = JSON.stringify(opts.message)
  const url = `${opts.base ?? 'http://harness.invalid'}/api/mcp${opts.profile === 'compact' ? '?profile=compact' : ''}`
  const req = new NextRequest(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${opts.token}`, 'content-type': 'application/json' },
    body,
  })
  const t0 = performance.now()
  const response = await handler(req)
  const text = await response.text()
  const latencyMs = Math.round((performance.now() - t0) * 100) / 100
  const log = opts.runId ? runs.get(opts.runId) : undefined
  if (opts.runId && !log) throw new Error(`run ${opts.runId} was not started`)
  if (!log) return { response, text, receipt: null }

  let parsed: { result?: { tools?: unknown[]; isError?: boolean }; error?: { code?: number } } = {}
  try { parsed = text ? JSON.parse(text) : {} } catch { /* a non-JSON body is counted as bytes only */ }
  const params = (opts.message.params ?? {}) as { name?: unknown }
  const receipt: Receipt = {
    runId: opts.runId as string,
    seq: log.length + 1,
    method: typeof opts.message.method === 'string' ? opts.message.method : '',
    tool: typeof params.name === 'string' ? params.name : null,
    profile: opts.profile,
    status: response.status,
    rpcError: typeof parsed.error?.code === 'number' ? parsed.error.code : null,
    toolError: typeof parsed.result?.isError === 'boolean' ? parsed.result.isError : null,
    latencyMs,
    requestBytes: utf8(body),
    responseBytes: utf8(text),
    manifestCount: Array.isArray(parsed.result?.tools) ? parsed.result.tools.length : null,
  }
  log.push(receipt)
  return { response, text, receipt }
}

/** Run an ordered sequence of calls in one profile under one run ID. */
export async function runSequence(
  handler: Handler,
  opts: { runId: string; profile: Profile; token: string; messages: Record<string, unknown>[] },
): Promise<Receipt[]> {
  startRun(opts.runId)
  try {
    for (const message of opts.messages) await measuredCall(handler, { ...opts, message })
  } finally { /* receipts are taken below even if a call threw */ }
  return endRun(opts.runId)
}

/** The deterministic CF-018A retrieval sequence: orient, search, read, ontology, status, then a tool only the full profile holds. */
export const retrievalSequence = (): Record<string, unknown>[] => [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cf019b-harness', version: '1' } } },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_research', arguments: { query: 'context foundry telemetry' } } },
  { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_rows', arguments: { collection: 'records', ids: ['context-foundry-019-telemetry'] } } },
  { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ontology_profile', arguments: { kind: 'game_design' } } },
  { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'pipeline_status', arguments: { strand: 'hand-grip' } } },
  { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'find_records', arguments: { query: 'context foundry' } } },
]
