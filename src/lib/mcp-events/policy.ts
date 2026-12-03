/**
 * The Summoning Bell: the MCP events extension (`io.modelcontextprotocol/events`) for the Council Board.
 *
 * This file is policy only. It touches no database and no network, so every rule the extension rests on is
 * cheap to test: which events exist, what ChatGPT may subscribe to, what a callback URL may be, and how a
 * failed delivery backs off. The ticket, its queue and its receipts stay in `src/lib/work/queue.ts`.
 *
 * Sources: SEP-3415 and OpenAI's plugin guide (developers.openai.com/plugins/build/mcp-events), read 2026-12-03.
 * ChatGPT supports webhook deliveries only: no poll, no stream, and no `gap`/`terminated` control envelopes. A
 * subscription that cannot be delivered therefore has to be refused when it is asked for, not left to time out.
 */
import { isIP } from 'node:net'

export function eventsEnabled(): boolean {
  return process.env.COUNCIL_MCP_EVENTS_ENABLED === '1'
}

export const EVENTS_EXTENSION = 'io.modelcontextprotocol/events'
/** What this server announces in `server/discover` and `initialize`. */
export const EVENTS_CAPABILITY = { delivery: ['webhook'] as const }

export const EVENT_TICKET_READY = 'council.ticket.ready'

/** One event per request, body at most 256 KiB (OpenAI's documented ceiling). */
export const MAX_PAYLOAD_BYTES = 262_144
/** Six attempts: the first, then five retries. `410` and `413` are never retried. */
export const MAX_ATTEMPTS = 6
export const BASE_BACKOFF_MS = 30_000
export const MAX_BACKOFF_MS = 60 * 60 * 1000
export const DELIVERY_TIMEOUT_MS = 8_000
export const VERIFY_TIMEOUT_MS = 8_000

export const SECRET_PREFIX = 'whsec_'
export const MIN_SECRET_BYTES = 24
export const MAX_SECRET_BYTES = 64

export type JsonSchema = Record<string, unknown>

export type EventDefinition = {
  name: string
  description: string
  /** The transports this event may travel on. ChatGPT reads `webhook`; nothing here is polled or streamed. */
  delivery: readonly ['webhook']
  inputSchema: JsonSchema
  payloadSchema: JsonSchema
}

export const EVENT_TICKET_DONE = 'council.ticket.done'
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

const TICKET_INPUT: JsonSchema = {
  type: 'object',
  properties: {
    lanes: { type: 'array', items: { type: 'string' }, maxItems: 20 },
    ticketId: { type: 'string', minLength: 1, maxLength: 128 },
  },
  additionalProperties: false,
}

function ticketDataSchema(done: boolean): JsonSchema {
  return {
    type: 'object',
    required: ['ticketId', 'lane', 'state', ...(done ? ['receiptRef', 'verificationStatus', 'completionKind'] : [])],
    properties: {
      ticketId: { type: 'string' }, lane: { type: 'string' },
      state: { const: done ? 'done' : 'ready' },
      ...(done ? {
        receiptRef: { type: 'string' },
        verificationStatus: { const: 'unverified' },
        completionKind: { enum: ['worker', 'manual'] },
      } : {}),
    },
    additionalProperties: false,
  }
}

export const EVENT_CATALOG: EventDefinition[] = [
  { name: EVENT_TICKET_READY, description: 'A new Council ticket is ready. Read the ticket for details.',
    delivery: ['webhook'], inputSchema: TICKET_INPUT, payloadSchema: ticketDataSchema(false) },
  { name: EVENT_TICKET_DONE, description: 'A Council ticket closed. Completion does not establish successful verification.',
    delivery: ['webhook'], inputSchema: { ...TICKET_INPUT, required: ['ticketId'] }, payloadSchema: ticketDataSchema(true) },
]

export function eventByName(name: string): EventDefinition | null {
  return EVENT_CATALOG.find((e) => e.name === name) ?? null
}

/** Pure: the next attempt's delay after `attempt` failures, capped at an hour. */
export function backoffMs(attempt: number): number {
  const n = Math.max(1, Math.floor(attempt))
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (n - 1))
}

/** The exact bytes the receiver will hash: one event per request, UTF-8. */
export function payloadBytes(payload: unknown): number {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8')
}

/** Pure: a `whsec_` secret must decode to 24 to 64 random bytes, per OpenAI's guide. */
export function secretFault(secret: unknown): string | null {
  if (typeof secret !== 'string' || !secret.startsWith(SECRET_PREFIX)) {
    return `The delivery secret must start with ${SECRET_PREFIX} and carry the base64 signing key.`
  }
  const body = secret.slice(SECRET_PREFIX.length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return 'The delivery secret is not base64.'
  const bytes = Buffer.from(body, 'base64')
  if (bytes.length < MIN_SECRET_BYTES || bytes.length > MAX_SECRET_BYTES) {
    return `The delivery secret decodes to ${bytes.length} bytes; it needs ${MIN_SECRET_BYTES} to ${MAX_SECRET_BYTES}.`
  }
  return null
}

const LOCAL_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback'])

/** Pure: true when a literal IP is publicly routable (IPv4 or IPv6). Hostnames are resolved at delivery time. */
export function isPublicIp(ip: string): boolean {
  const version = isIP(ip)
  if (version === 4) {
    const parts = ip.split('.').map(Number)
    const [a, b] = parts
    if (parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false
    if (a === 0 || a === 10 || a === 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a >= 224) return false
    return true
  }
  if (version === 6) {
    const lower = ip.toLowerCase()
    if (lower === '::' || lower === '::1') return false
    const mapped = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower)
    if (mapped) return isPublicIp(mapped[1])
    if (/^f[cd]/.test(lower)) return false
    if (/^fe[89ab]/.test(lower)) return false
    if (/^ff/.test(lower)) return false
    if (lower.startsWith('::ffff:')) return false
    return true
  }
  return false
}

/**
 * Pure: why this callback URL may not be subscribed, or null. The URL must be https, carry no credentials, and
 * name a public host. A literal private address is refused here; a hostname is resolved and checked again at
 * delivery time (`deliver.ts`), because DNS can change between subscribe and deliver.
 */
export function callbackUrlFault(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return 'The subscription needs a delivery.url.'
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return 'The delivery.url is not a URL.'
  }
  if (url.protocol !== 'https:') return 'The delivery.url must be https; a callback over http is refused.'
  if (url.hash) return 'Callback fragments are not allowed.'
  if (url.username || url.password) return 'The delivery.url may not carry credentials.'
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (LOCAL_HOSTNAMES.has(host)) return `The delivery.url names ${host}, which is not a public host.`
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return `The delivery.url names ${host}, which is not a public host.`
  }
  if (isIP(host) && !isPublicIp(host)) return `The delivery.url names ${host}, which is not a public address.`
  return null
}

/** Pure: the lanes a subscription asked for. An empty list means every lane. */
export function filtersFrom(args: unknown): { lanes: string[]; ticketId?: string } {
  const input = args && typeof args === 'object' ? args as Record<string, unknown> : {}
  const lanes = Array.isArray(input.lanes)
    ? [...new Set(input.lanes.filter((l): l is string => typeof l === 'string' && !!l.trim()).map(l => l.trim()))].sort().slice(0, 20)
    : []
  return { lanes, ...(typeof input.ticketId === 'string' && input.ticketId ? { ticketId: input.ticketId } : {}) }
}

export function argumentFault(name: string, args: unknown): string | null {
  if (args !== undefined && (args === null || typeof args !== 'object' || Array.isArray(args))) return 'Invalid arguments'
  const a = (args ?? {}) as Record<string, unknown>
  if (Object.keys(a).some(k => k !== 'lanes' && k !== 'ticketId')) return 'Unknown filter'
  if ('lanes' in a && (!Array.isArray(a.lanes) || a.lanes.length > 20 || a.lanes.some(x => typeof x !== 'string' || !x.trim() || x.length > 128))) return 'Invalid lanes'
  if ('ticketId' in a && (typeof a.ticketId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(a.ticketId))) return 'Invalid ticketId'
  if (name === EVENT_TICKET_DONE && !a.ticketId) return 'Completion requires an exact ticketId'
  return null
}

/** Pure: why this subscription request may not be taken, or null. */
export function subscriptionFault(input: { name?: unknown; delivery?: unknown }): string | null {
  const name = typeof input.name === 'string' ? input.name : ''
  if (!name) return 'events/subscribe needs the event name.'
  if (!eventByName(name)) return `No event named ${name}. events/list names the ones this server publishes.`
  const delivery = input.delivery && typeof input.delivery === 'object'
    ? (input.delivery as Record<string, unknown>)
    : null
  if (!delivery) return 'events/subscribe needs delivery: {mode: "webhook", url, secret}.'
  const mode = typeof delivery.mode === 'string' ? delivery.mode : ''
  if (mode !== 'webhook') {
    return `This server delivers over webhook only (got ${mode || 'no mode'}); it opens no stream and answers no poll, `
      + 'so a subscription by any other mode would never arrive.'
  }
  return callbackUrlFault(delivery.url) ?? secretFault(delivery.secret)
}
