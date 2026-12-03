import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { deliverOnce, verifyCallback } from '../deliver'
import { verifyDelivery } from '../sign'
import type { DeliveryRow } from '../store'

const SECRET = 'whsec_MfK3y9b2Q0dC8x0m8h3jK7p2wq5v1n4z'
const PAYLOAD = {
  eventId: 'evt_abc',
  name: 'council.ticket.ready',
  timestamp: '2026-12-03T19:00:00.000Z',
  data: { ticketId: 'cmx_fixture', lane: 'mcp-events-fixture', state: 'ready' },
  cursor: null,
}

type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string }

let server: ReturnType<typeof createServer>
let base = ''
let seen: Seen[] = []
let answer: (req: IncomingMessage, res: ServerResponse) => void = (req, res) => {
  void req
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end('{}')
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body })
      answer(req, res)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('no test port')
  base = `http://127.0.0.1:${address.port}`
})

afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())) })

function row(overrides: Partial<DeliveryRow> = {}): DeliveryRow {
  return {
    id: 'dlv_1', eventId: 'evt_abc', subscriptionId: 'sub_1', type: 'council.ticket.ready',
    payload: PAYLOAD, state: 'pending', attempts: 0,
    callbackUrl: `${base}/hook`, secret: SECRET, clientId: 'chatgpt', ...overrides,
  }
}

// These tests run against a loopback receiver, so they pass the two guards that keep production on https and
// public addresses. Both guards are tested for real below and in policy.test.ts.
const testOpts = { allowPrivateAddresses: true, allowInsecure: true }

describe('event delivery', () => {
  it('posts one signed event with Standard Webhooks headers and a verifying signature', async () => {
    seen = []
    const out = await deliverOnce(row(), testOpts)
    expect(out.state).toBe('delivered')
    expect(out.status).toBe(200)
    expect(seen).toHaveLength(1)
    const [request] = seen
    expect(request.method).toBe('POST')
    expect(request.headers['content-type']).toBe('application/json')
    expect(request.headers['webhook-id']).toBe('evt_abc')
    expect(request.headers['x-mcp-subscription-id']).toBe('sub_1')
    expect(request.headers['x-mcp-extension']).toBe('io.modelcontextprotocol/events')
    expect(Number(request.headers['webhook-timestamp'])).toBeGreaterThan(0)
    expect(verifyDelivery({
      id: String(request.headers['webhook-id']),
      body: request.body,
      secret: SECRET,
      timestamp: String(request.headers['webhook-timestamp']),
      signature: String(request.headers['webhook-signature']),
    })).toBe(true)
    expect(JSON.parse(request.body)).toEqual(PAYLOAD)
  })

  it('does not follow a redirect', async () => {
    seen = []
    answer = (req, res) => { void req; res.writeHead(302, { location: 'https://elsewhere.example.com/' }); res.end() }
    const out = await deliverOnce(row(), testOpts)
    expect(out.state).toBe('failed')
    expect(out.status).toBe(302)
    expect(seen).toHaveLength(1)
    expect(out.revoked).toBe(false)
    answer = (req, res) => { void req; res.writeHead(200); res.end('{}') }
  })

  it('retries a 500 with backoff, and gives up after the sixth attempt', async () => {
    answer = (req, res) => { void req; res.writeHead(500); res.end('nope') }
    const first = await deliverOnce(row(), testOpts)
    expect(first.state).toBe('pending')
    expect(first.attempt).toBe(1)
    expect(first.retryAt).not.toBeNull()
    const sixth = await deliverOnce(row({ attempts: 5 }), testOpts)
    expect(sixth.state).toBe('failed')
    expect(sixth.retryAt).toBeNull()
    answer = (req, res) => { void req; res.writeHead(200); res.end('{}') }
  })

  it('never retries 410 or 413, and marks 410 as a revocation', async () => {
    answer = (req, res) => { void req; res.writeHead(410); res.end() }
    const gone = await deliverOnce(row(), testOpts)
    expect(gone.state).toBe('failed')
    expect(gone.revoked).toBe(true)
    answer = (req, res) => { void req; res.writeHead(413); res.end() }
    const big = await deliverOnce(row(), testOpts)
    expect(big.state).toBe('failed')
    expect(big.retryAt).toBeNull()
    answer = (req, res) => { void req; res.writeHead(200); res.end('{}') }
  })

  it('refuses a loopback callback when the production guards are on', async () => {
    seen = []
    const out = await deliverOnce(row(), { allowInsecure: true })
    expect(out.state).toBe('failed')
    expect(out.error).toMatch(/not a public address/)
    expect(seen).toHaveLength(0)
  })
})

describe('callback verification', () => {
  it('rejects a header-only echo', async () => {
    answer = (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'x-mcp-challenge': String(req.headers['x-mcp-challenge'] ?? '') })
      res.end('{}')
    }
    const out = await verifyCallback({ url: `${base}/hook`, secret: SECRET, challenge: 'chal_1', ...testOpts })
    expect(out.ok).toBe(false)
  })

  it('takes a receiver that echoes the challenge in the body', async () => {
    answer = (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      void req
      res.end(JSON.stringify({ challenge: JSON.parse(seen.at(-1)!.body).challenge }))
    }
    const out = await verifyCallback({ url: `${base}/hook`, secret: SECRET, challenge: 'chal_2', subscriptionId: 'sub_expected', ...testOpts })
    expect(out).toEqual({ ok: true })
    const request = seen.at(-1)!
    expect(JSON.parse(request.body)).toEqual({ type: 'verification', challenge: 'chal_2' })
    expect(request.headers['x-mcp-subscription-id']).toBe('sub_expected')
    expect(verifyDelivery({ id: String(request.headers['webhook-id']), timestamp: String(request.headers['webhook-timestamp']), signature: String(request.headers['webhook-signature']), body: request.body, secret: SECRET })).toBe(true)
  })

  it('refuses a 2xx that does not echo the challenge', async () => {
    answer = (req, res) => { void req; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"challenge":"other"}') }
    const out = await verifyCallback({ url: `${base}/hook`, secret: SECRET, challenge: 'chal_3', ...testOpts })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.reason).toMatch(/echo/)
  })

  it('refuses a callback that answers 404', async () => {
    answer = (req, res) => { void req; res.writeHead(404); res.end() }
    const out = await verifyCallback({ url: `${base}/hook`, secret: SECRET, ...testOpts })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.reason).toMatch(/404/)
    answer = (req, res) => { void req; res.writeHead(200); res.end('{}') }
  })
})
