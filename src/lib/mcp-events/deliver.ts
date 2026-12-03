/**
 * Signed webhook delivery for the events extension, and the callback check made at subscribe time.
 *
 * One attempt is one POST: standard Webhooks headers, a fresh timestamp and signature per attempt, no redirects,
 * a hard timeout, and the 256 KiB body cap. The outcome is returned, never persisted here, so a test can hold the
 * sender against a local receiver without a database. `deliverPending` is the only part that writes: it takes due
 * rows from the outbox, attempts each, and records the receipt.
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { request as httpsRequest } from 'node:https'
import { randomUUID } from 'node:crypto'
import type { DeliveryRow, EventsDb } from './store'
import { closeDelivery, dueDeliveries, deliveryStillAuthorized, revokeSubscription } from './store'
import {
  callbackUrlFault, backoffMs, DELIVERY_TIMEOUT_MS, EVENTS_EXTENSION, isPublicIp, MAX_ATTEMPTS, MAX_PAYLOAD_BYTES,
  payloadBytes, VERIFY_TIMEOUT_MS,
} from './policy'
import { signDelivery } from './sign'

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>
export type LookupLike = (host: string) => Promise<{ address: string; family: number }[]>

export type Attempt = {
  state: 'delivered' | 'pending' | 'failed'
  attempt: number
  status: number | null
  error: string | null
  retryAt: Date | null
  /** A 410 means the receiver no longer wants the subscription, so it is revoked rather than retried. */
  revoked: boolean
}

const defaultFetch: FetchLike = (url, init) => fetch(url, init)
const defaultLookup: LookupLike = (host) => dnsLookup(host, { all: true, verbatim: true })

/** Null when every address the host resolves to is public; else the reason. Resolved at delivery time, never cached. */
export async function addressFault(url: URL, lookup: LookupLike): Promise<string | null> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return isPublicIp(host) ? null : `${host} is not a public address`
  let rows: { address: string }[]
  try {
    rows = await lookup(host)
  } catch {
    return `Could not resolve ${host}`
  }
  if (!rows.length) return `${host} resolves to no address`
  const bad = rows.find((r) => !isPublicIp(r.address))
  return bad ? `${host} resolves to ${bad.address}, which is not a public address` : null
}

/** Pin the actual TLS connection to a checked address; never let fetch resolve the host again.
 * TLS certificate and Host verification still use the original URL hostname.
 */
export async function pinnedFetch(raw: string, init: RequestInit, lookup: LookupLike = defaultLookup): Promise<Response> {
  const fault = callbackUrlFault(raw)
  if (fault) throw new Error(fault)
  const url = new URL(raw)
  const host = url.hostname.replace(/^\\[|\\]$/g, '')
  const rows = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host)
  if (!rows.length || rows.some(r => !isPublicIp(r.address) || isIP(r.address) !== r.family)) {
    throw new Error('Callback DNS did not resolve exclusively to permitted public addresses')
  }
  const target = rows[0]
  return new Promise<Response>((resolve, reject) => {
    const req = httpsRequest(url, {
      method: 'POST',
      agent: false,
      family: target.family,
      autoSelectFamily: false,
      lookup: (_hostname, options, cb) => {
        if (options.all) cb(null, [target])
        else cb(null, target.address, target.family)
      },
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      signal: init.signal ?? undefined,
    }, res => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 16384) { res.destroy(new Error('Callback response too large')); return }
        chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        const headers = new Headers()
        for (const [key, value] of Object.entries(res.headers)) {
          if (typeof value === 'string') headers.set(key, value)
          else if (Array.isArray(value)) for (const v of value) headers.append(key, v)
        }
        const status = res.statusCode ?? 500
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers }))
      })
    })
    req.on('error', reject)
    req.end(typeof init.body === 'string' ? init.body : undefined)
  })
}

function transport(opts: { fetchImpl?: FetchLike; lookup?: LookupLike; allowPrivateAddresses?: boolean; allowInsecure?: boolean }): FetchLike {
  if (process.env.NODE_ENV !== 'production' && opts.fetchImpl) return opts.fetchImpl
  if (process.env.NODE_ENV !== 'production' && opts.allowPrivateAddresses && opts.allowInsecure) return defaultFetch
  return (url, init) => pinnedFetch(url, init, opts.lookup ?? defaultLookup)
}

/** One delivery attempt. Pure about storage: it returns what happened and lets the caller record it. */
export async function deliverOnce(row: DeliveryRow, opts: {
  now?: Date
  fetchImpl?: FetchLike
  lookup?: LookupLike
  allowPrivateAddresses?: boolean
  /** Tests only, and never honoured in production: a loopback receiver cannot serve https. */
  allowInsecure?: boolean
  timeoutMs?: number
} = {}): Promise<Attempt> {
  const now = opts.now ?? new Date()
  const attempt = row.attempts + 1
  const fail = (error: string, status: number | null, fatal = false): Attempt => ({
    state: fatal || attempt >= MAX_ATTEMPTS ? 'failed' : 'pending',
    attempt,
    status,
    error,
    retryAt: fatal || attempt >= MAX_ATTEMPTS ? null : new Date(now.getTime() + backoffMs(attempt)),
    revoked: status === 410,
  })

  const body = JSON.stringify(row.payload)
  if (payloadBytes(row.payload) > MAX_PAYLOAD_BYTES) {
    return { state: 'failed', attempt, status: null, error: `Payload over ${MAX_PAYLOAD_BYTES} bytes`, retryAt: null, revoked: false }
  }
  let url: URL
  try {
    url = new URL(row.callbackUrl)
  } catch {
    return fail('The callback URL is not a URL', null, true)
  }
  if (url.protocol !== 'https:' && !(opts.allowInsecure && process.env.NODE_ENV !== 'production')) {
    return fail('The callback URL is not https', null, true)
  }
  if (!(opts.allowPrivateAddresses && process.env.NODE_ENV !== 'production')) {
    const fault = await addressFault(url, opts.lookup ?? defaultLookup)
    if (fault) return fail(fault, null, true)
  }

  const signed = signDelivery({ id: row.eventId, body, secret: row.secret, now })
  let res: Response
  try {
    res = await transport(opts)(url.toString(), {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(opts.timeoutMs ?? DELIVERY_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'council-board-mcp-events/1.0 (+https://bars-engine.vercel.app/api/mcp)',
        'webhook-id': signed.id,
        'webhook-timestamp': signed.timestamp,
        'webhook-signature': signed.signature,
        'x-mcp-subscription-id': row.subscriptionId,
        'x-mcp-extension': EVENTS_EXTENSION,
      },
      body,
    })
  } catch (e) {
    return fail(`Delivery failed: ${e instanceof Error ? e.message : String(e)}`, null)
  }

  if (res.status >= 200 && res.status < 300) {
    return { state: 'delivered', attempt, status: res.status, error: null, retryAt: null, revoked: false }
  }
  // A redirect is never followed (OpenAI's guide forbids it for delivery and for the callback check), and it is not
  // retried either: the same URL would answer the same redirect, so the subscription is misconfigured, not unlucky.
  if (res.status >= 300 && res.status < 400) {
    return { state: 'failed', attempt, status: res.status, error: `Receiver answered ${res.status}; redirects are not followed`, retryAt: null, revoked: false }
  }
  if (res.status === 410) return { state: 'failed', attempt, status: 410, error: 'Receiver answered 410 Gone', retryAt: null, revoked: true }
  if (res.status === 413) return { state: 'failed', attempt, status: 413, error: 'Receiver answered 413 Payload Too Large', retryAt: null, revoked: false }
  // 408 and 429 are the two 4xx a later attempt can fix; any other 4xx is the receiver refusing this event for good.
  if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
    return { state: 'failed', attempt, status: res.status, error: `Receiver answered ${res.status}`, retryAt: null, revoked: false }
  }
  return fail(`Receiver answered ${res.status}`, res.status)
}

export type DeliveryRun = {
  attempted: number
  delivered: number
  pending: number
  failed: number
  revoked: number
  refused: string[]
}

/**
 * The retry engine, run by the existing hourly tick (`src/lib/work/tick.ts`) and once inline when an event is
 * emitted. It adds no scheduler and no queue: it reads the same outbox it wrote.
 */
export async function deliverPending(db: EventsDb, opts: {
  now?: Date
  eventId?: string
  limit?: number
  fetchImpl?: FetchLike
  lookup?: LookupLike
  allowPrivateAddresses?: boolean
} = {}): Promise<DeliveryRun> {
  const now = opts.now ?? new Date()
  const run: DeliveryRun = { attempted: 0, delivered: 0, pending: 0, failed: 0, revoked: 0, refused: [] }
  for (let i = 0; i < (opts.limit ?? 25); i++) {
    const [row] = await dueDeliveries(db, { now: opts.now ?? new Date(), eventId: opts.eventId, limit: 1 })
    if (!row || !row.leaseToken) break
    if (!(await deliveryStillAuthorized(db, row))) continue
    const out = await deliverOnce(row, opts)
    run.attempted += 1
    if (out.state === 'delivered') run.delivered += 1
    else if (out.state === 'pending') run.pending += 1
    else run.failed += 1
    const recorded = await closeDelivery(db, {
      id: row.id,
      leaseToken: row.leaseToken,
      state: out.state,
      attempts: out.attempt,
      status: out.status,
      error: out.error,
      nextAttemptAt: out.retryAt ?? now,
      now,
    })
    if (!recorded) { run.refused.push(`${row.eventId}: delivery lease lost`); continue }
    if (out.revoked) {
      run.revoked += 1
      await revokeSubscription(db, { clientId: row.clientId, id: row.subscriptionId })
    }
    if (out.error) run.refused.push(`${row.eventId}: ${out.error}`)
  }
  return run
}

/**
 * The callback check at subscribe time: one signed POST carrying a challenge. A receiver proves it owns the URL by
 * answering 2xx with the challenge echoed, in the JSON body or an `x-mcp-challenge` header. OpenAI's guide asks for
 * a fresh single-use challenge and a 2xx; the exact echo field is not documented, so both forms are accepted and the
 * reason a check failed is reported back as CallbackEndpointError.
 */
export async function verifyCallback(input: {
  url: string
  secret: string
  challenge?: string
  now?: Date
  fetchImpl?: FetchLike
  lookup?: LookupLike
  allowPrivateAddresses?: boolean
  allowInsecure?: boolean
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const challenge = input.challenge ?? randomUUID()
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    return { ok: false, reason: 'The callback URL is not a URL' }
  }
  if (url.protocol !== 'https:' && !(input.allowInsecure && process.env.NODE_ENV !== 'production')) {
    return { ok: false, reason: 'The callback URL is not https' }
  }
  if (!(input.allowPrivateAddresses && process.env.NODE_ENV !== 'production')) {
    const fault = await addressFault(url, input.lookup ?? defaultLookup)
    if (fault) return { ok: false, reason: fault }
  }
  const body = JSON.stringify({ type: 'mcp.events.verification', extension: EVENTS_EXTENSION, challenge })
  const signed = signDelivery({ id: `msg_${challenge}`, body, secret: input.secret, now: input.now })
  let res: Response
  try {
    res = await transport(input)(url.toString(), {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'user-agent': 'council-board-mcp-events/1.0',
        'webhook-id': signed.id,
        'webhook-timestamp': signed.timestamp,
        'webhook-signature': signed.signature,
        'x-mcp-challenge': challenge,
        'x-mcp-extension': EVENTS_EXTENSION,
      },
      body,
    })
  } catch (e) {
    return { ok: false, reason: `The callback did not answer: ${e instanceof Error ? e.message : String(e)}` }
  }
  if (res.status < 200 || res.status >= 300) return { ok: false, reason: `The callback answered ${res.status}` }
  const header = res.headers.get('x-mcp-challenge')
  if (header === challenge) return { ok: true }
  const text = await res.text().catch(() => '')
  let echoed = ''
  try {
    const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    echoed = typeof parsed.challenge === 'string' ? parsed.challenge : ''
    if (!echoed && parsed.data && typeof parsed.data === 'object') {
      const data = parsed.data as Record<string, unknown>
      echoed = typeof data.challenge === 'string' ? data.challenge : ''
    }
  } catch {
    echoed = ''
  }
  if (echoed === challenge) return { ok: true }
  return { ok: false, reason: 'The callback did not echo the challenge' }
}
