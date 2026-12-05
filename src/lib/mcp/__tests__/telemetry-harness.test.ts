import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ $queryRaw: vi.fn(), workTicket: { findMany: vi.fn() } }))
const store = vi.hoisted(() => ({ latestDoc: vi.fn(), findDocs: vi.fn(), findResearch: vi.fn(), listResearchReferences: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: dbm }))
const FIXTURE_TEXT: Record<string, string> = {
  'ontology/manifest.yaml': 'load_profiles:\n  game_design:\n    - ontology/aqal.md\n    - ontology/stages.md\n  council_deliberation:\n    - ontology/faces.md\n',
  'council/pipeline.yaml': 'pipeline:\n  field_owners:\n    felt_sense: shaman\n    breakpoints: challenger\n    obligations: regent\n',
}
vi.mock('@/lib/board/content-store', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  readText: vi.fn(async (path: string) => FIXTURE_TEXT[path] ?? null),
}))
vi.mock('@/lib/board/store', () => store)
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))

import { POST } from '@/app/api/mcp/route'
import { endRun, measuredCall, retrievalSequence, runSequence, SELECTED_RESEARCH_ID, startRun, totals } from '../telemetry-harness'

const TOKEN = 'fixture-token'
const corpus = Array.from({ length: 6 }, (_, i) => ({
  id: `fixture-record-${i}`, title: `Fixture 研究 record ${i} — café ☕`, status: 'draft', score: 9 - i,
  snippet: 'x'.repeat(200), tags: ['a', 'b'], path: `council/research/fixture-${i}.md`,
}))
const doc = { title: 'Fixture ünïcode record', body: 'é'.repeat(300), kind: 'research', status: 'draft' }

beforeEach(() => {
  vi.resetAllMocks()
  process.env.COUNCIL_MENU_TOKEN = TOKEN
  store.findResearch.mockResolvedValue(corpus)
  store.latestDoc.mockResolvedValue(doc)
  store.findDocs.mockResolvedValue([])
  store.listResearchReferences.mockResolvedValue([{ id: 'fixture-ref-1', sha256: 'a'.repeat(64) }])
  dbm.$queryRaw.mockResolvedValue([])
  dbm.workTicket.findMany.mockResolvedValue([])
})

const call = (runId: string | undefined, profile: 'full' | 'compact', message: Record<string, unknown>, token = TOKEN) =>
  measuredCall(POST, { runId, profile, token, message })

describe('Context Foundry telemetry harness', () => {
  it('counts UTF-8 bytes of the real request and response, not characters', async () => {
    startRun('run-unicode-1')
    const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_rows', arguments: { collection: 'records', ids: ['日本語-é'] } } }
    const { text, receipt } = await call('run-unicode-1', 'full', message)
    endRun('run-unicode-1')
    expect(receipt!.requestBytes).toBe(Buffer.byteLength(JSON.stringify(message), 'utf8'))
    expect(receipt!.requestBytes).toBeGreaterThan(JSON.stringify(message).length)
    expect(receipt!.responseBytes).toBe(Buffer.byteLength(text, 'utf8'))
    expect(receipt!.responseBytes).toBeGreaterThan(text.length)
    expect(receipt).toMatchObject({ method: 'tools/call', tool: 'read_rows', profile: 'full', status: 200, rpcError: null, toolError: false })
  })

  it('records the advertised tool count per profile', async () => {
    startRun('run-manifest-1')
    const full = await call('run-manifest-1', 'full', { jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const compact = await call('run-manifest-1', 'compact', { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    endRun('run-manifest-1')
    expect(compact.receipt!.manifestCount).toBe(7)
    expect(full.receipt!.manifestCount).toBeGreaterThan(compact.receipt!.manifestCount!)
    expect(compact.receipt!.responseBytes).toBeLessThan(full.receipt!.responseBytes)
  })

  it('records a hidden-tool denial in the compact profile as an error, and the full profile serves it', async () => {
    startRun('run-denial-1')
    const hidden = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'find_records', arguments: { query: 'x' } } }
    const denied = await call('run-denial-1', 'compact', hidden)
    const served = await call('run-denial-1', 'full', hidden)
    endRun('run-denial-1')
    expect(denied.receipt).toMatchObject({ profile: 'compact', rpcError: -32602 })
    expect(served.receipt).toMatchObject({ profile: 'full', rpcError: null, toolError: false })
  })

  it('records an auth refusal and a malformed call as failures with their status', async () => {
    startRun('run-errors-1')
    const refused = await call('run-errors-1', 'full', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'wrong-token')
    const unknown = await call('run-errors-1', 'full', { jsonrpc: '2.0', id: 2, method: 'nope/nope' })
    const receipts = endRun('run-errors-1')
    expect(refused.receipt!.status).toBe(401)
    expect(unknown.receipt!.rpcError).toBe(-32601)
    expect(totals(receipts).failures).toBe(2)
  })

  it('records nothing without a run ID, and refuses an unstarted or malformed one', async () => {
    const { receipt, text } = await call(undefined, 'full', { jsonrpc: '2.0', id: 1, method: 'ping' })
    expect(receipt).toBeNull()
    expect(text).toContain('"result"')
    await expect(call('run-never-started', 'full', { jsonrpc: '2.0', id: 1, method: 'ping' })).rejects.toThrow('not started')
    expect(() => startRun('BAD ID')).toThrow('run ID')
    startRun('run-dupe-0001')
    expect(() => startRun('run-dupe-0001')).toThrow('already exists')
    endRun('run-dupe-0001')
  })

  it('keeps concurrent runs apart', async () => {
    startRun('run-alpha-001'); startRun('run-beta-0001')
    await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => call('run-alpha-001', 'full', { jsonrpc: '2.0', id: i, method: 'ping' })),
      ...Array.from({ length: 3 }, (_, i) => call('run-beta-0001', 'compact', { jsonrpc: '2.0', id: i, method: 'ping' })),
    ])
    const a = endRun('run-alpha-001'); const b = endRun('run-beta-0001')
    expect(a).toHaveLength(5); expect(b).toHaveLength(3)
    expect(a.every(r => r.runId === 'run-alpha-001' && r.profile === 'full')).toBe(true)
    expect(b.every(r => r.runId === 'run-beta-0001' && r.profile === 'compact')).toBe(true)
  })

  it('keeps no request or response text, query text or credential in a receipt', async () => {
    startRun('run-secrets-1')
    await call('run-secrets-1', 'full', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_research', arguments: { query: 'SECRET-QUERY-TEXT' } } })
    const dump = JSON.stringify(endRun('run-secrets-1'))
    expect(dump).not.toContain('SECRET-QUERY-TEXT')
    expect(dump).not.toContain(TOKEN)
    expect(dump).not.toContain('Fixture')
  })

  it('refuses an unknown run before the handler runs', async () => {
    const handler = vi.fn(async () => new Response('{}'))
    await expect(measuredCall(handler, { runId: 'run-unknown-01', profile: 'full', token: TOKEN, message: { jsonrpc: '2.0', id: 1, method: 'ping' } })).rejects.toThrow('not started')
    expect(handler).not.toHaveBeenCalled()
  })

  it('keeps a partial receipt with an explicit transport failure when the handler throws, and releases the run', async () => {
    const boom = async () => { throw new TypeError('secret socket detail') }
    startRun('run-throw-0001')
    await expect(measuredCall(boom, { runId: 'run-throw-0001', profile: 'full', token: TOKEN, message: { jsonrpc: '2.0', id: 1, method: 'ping' } })).rejects.toThrow('transport failure')
    const receipts = endRun('run-throw-0001')
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).toMatchObject({ status: 0, transportError: 'TypeError', responseBytes: 0 })
    expect(JSON.stringify(receipts)).not.toContain('secret socket detail')
    expect(totals(receipts).failures).toBe(1)
  })

  it('runSequence returns the partial receipts when the handler throws midway, and frees the run ID', async () => {
    let n = 0
    const flaky = async (req: Parameters<typeof POST>[0]) => { if (++n === 3) throw new Error('down'); return POST(req) }
    const receipts = await runSequence(flaky, { runId: 'run-flaky-0001', profile: 'full', token: TOKEN, messages: retrievalSequence() })
    expect(receipts).toHaveLength(3)
    expect(receipts[2]).toMatchObject({ transportError: 'Error', status: 0 })
    startRun('run-flaky-0001'); endRun('run-flaky-0001')
  })

  it('runSequence releases the run when a non-transport error escapes, and never frees another caller\'s run', async () => {
    await expect(runSequence(POST, { runId: 'run-escape-001', profile: 'bogus' as never, token: TOKEN, messages: [null as never] })).rejects.toThrow()
    startRun('run-escape-001'); endRun('run-escape-001')
    startRun('run-held-00001')
    await expect(runSequence(POST, { runId: 'run-held-00001', profile: 'full', token: TOKEN, messages: [] })).rejects.toThrow('already exists')
    expect(() => startRun('run-held-00001')).toThrow('already exists')
    endRun('run-held-00001')
  })

  it('runs the exact sit-stand sequence in both profiles and records the missing compact capability without a fallback', async () => {
    store.findResearch.mockResolvedValue([{ ...corpus[0], id: SELECTED_RESEARCH_ID }, ...corpus.slice(1)])
    const seq = retrievalSequence()
    expect(seq[2]).toMatchObject({ params: { name: 'search_research', arguments: { query: 'foundry inheritance sit stand', limit: 5 } } })
    expect(seq[3]).toMatchObject({ params: { arguments: { ids: [SELECTED_RESEARCH_ID] } } })
    expect(seq[4]).toMatchObject({ params: { name: 'list_research_references', arguments: { researchId: SELECTED_RESEARCH_ID } } })
    const full = await runSequence(POST, { runId: 'run-seq-full-1', profile: 'full', token: TOKEN, messages: retrievalSequence() })
    const compact = await runSequence(POST, { runId: 'run-seq-compact', profile: 'compact', token: TOKEN, messages: retrievalSequence() })
    const tf = totals(full); const tc = totals(compact)
    expect(full).toHaveLength(5); expect(compact).toHaveLength(5)
    expect(full.map(r => r.tool)).toEqual(compact.map(r => r.tool))
    expect(tf.failures).toBe(0)
    expect(tc.failures).toBe(1)
    expect(compact[4]).toMatchObject({ tool: 'list_research_references', rpcError: -32602, capability: 'missing' })
    expect(full.every(r => r.capability === null)).toBe(true)
    expect(tc.requestBytes).toBe(tf.requestBytes)
    expect(tc.responseBytes).toBeLessThan(tf.responseBytes)
    expect(full.reduce((n, r) => n + r.requestBytes, 0)).toBe(tf.requestBytes)
    if (process.env.CF019_RECEIPTS) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(process.env.CF019_RECEIPTS, JSON.stringify({
        modelTokenCounts: 'unknown: not measured; bytes only', corpus: 'in-test fixtures (mocked store), no live data',
        full: { totals: tf, receipts: full }, compact: { totals: tc, receipts: compact },
      }, null, 2))
    }
  })
})
