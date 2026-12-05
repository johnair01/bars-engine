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
  /** Set when the handler threw before any response existed: the error class name only, never its message. */
  transportError: string | null
  /** 'missing' when the compact profile refused a tool it does not expose. The harness never substitutes another tool. */
  capability: 'missing' | null
}

/** Thrown by measuredCall after it has stored a partial receipt for a handler that threw. */
export class TransportFailure extends Error {
  constructor(readonly runId: string, readonly cause: unknown) { super(`transport failure in run ${runId}`) }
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
    failures: t.failures + (r.rpcError !== null || r.toolError === true || r.status >= 400 || r.transportError !== null ? 1 : 0),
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
  // The run is checked before the handler runs, so an unknown run ID never reaches the gateway.
  const log = opts.runId ? runs.get(opts.runId) : undefined
  if (opts.runId && !log) throw new Error(`run ${opts.runId} was not started`)
  const method = typeof opts.message.method === 'string' ? opts.message.method : ''
  const params = (opts.message.params ?? {}) as { name?: unknown }
  const tool = typeof params.name === 'string' ? params.name : null
  const base = { method, tool, profile: opts.profile, requestBytes: utf8(body) }

  const t0 = performance.now()
  let response: Response
  let text: string
  try {
    response = await handler(req)
    text = await response.text()
  } catch (error) {
    if (log) {
      log.push({
        runId: opts.runId as string, seq: log.length + 1, ...base, status: 0, rpcError: null, toolError: null,
        latencyMs: Math.round((performance.now() - t0) * 100) / 100, responseBytes: 0, manifestCount: null,
        transportError: error instanceof Error ? error.name : 'unknown', capability: null,
      })
      throw new TransportFailure(opts.runId as string, error)
    }
    throw error
  }
  const latencyMs = Math.round((performance.now() - t0) * 100) / 100
  if (!log) return { response, text, receipt: null }

  let parsed: { result?: { tools?: unknown[]; isError?: boolean }; error?: { code?: number; message?: string } } = {}
  try { parsed = text ? JSON.parse(text) : {} } catch { /* a non-JSON body is counted as bytes only */ }
  const rpcError = typeof parsed.error?.code === 'number' ? parsed.error.code : null
  const receipt: Receipt = {
    runId: opts.runId as string,
    seq: log.length + 1,
    ...base,
    status: response.status,
    rpcError,
    toolError: typeof parsed.result?.isError === 'boolean' ? parsed.result.isError : null,
    latencyMs,
    responseBytes: utf8(text),
    manifestCount: Array.isArray(parsed.result?.tools) ? parsed.result.tools.length : null,
    transportError: null,
    capability: opts.profile === 'compact' && rpcError === -32602 && /not exposed by compact profile/.test(parsed.error?.message ?? '') ? 'missing' : null,
  }
  log.push(receipt)
  return { response, text, receipt }
}

/**
 * Run an ordered sequence of calls in one profile under one run ID. A handler that throws stops the sequence; the receipts
 * taken so far, the failed call included as a transport failure, are returned. Any other error is rethrown after the run
 * is released. A run ID that already exists is refused before anything is released, so another caller's run survives.
 */
export async function runSequence(
  handler: Handler,
  opts: { runId: string; profile: Profile; token: string; messages: Record<string, unknown>[] },
): Promise<Receipt[]> {
  startRun(opts.runId)
  let receipts: Receipt[] = []
  try {
    for (const message of opts.messages) {
      try { await measuredCall(handler, { ...opts, message }) } catch (error) {
        if (error instanceof TransportFailure) break
        throw error
      }
    }
  } finally { receipts = endRun(opts.runId) }
  return receipts
}

/** The research record every retrieval sequence selects. */
export const SELECTED_RESEARCH_ID = 'foundry-inheritance-001-sit-stand'

/**
 * The deterministic sit-stand retrieval sequence: orient, list, search for the exact query with limit 5, read the selected
 * record, then list its research references. The compact profile does not expose list_research_references; that call is
 * kept and its refusal is recorded as a missing capability. No other tool stands in for it.
 */
export const retrievalSequence = (): Record<string, unknown>[] => [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cf019b-harness', version: '1' } } },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_research', arguments: { query: 'foundry inheritance sit stand', limit: 5 } } },
  { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_rows', arguments: { collection: 'records', ids: [SELECTED_RESEARCH_ID] } } },
  { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_research_references', arguments: { researchId: SELECTED_RESEARCH_ID } } },
]
