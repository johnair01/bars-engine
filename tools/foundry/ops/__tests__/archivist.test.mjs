// node --test tools/foundry/ops/__tests__/archivist.test.mjs   (offline: no store, no model)
import test from 'node:test'
import assert from 'node:assert/strict'
import { terms, variants, idTokens, select, extract, compact, enumChoice, mcpClient, baseUrl, undertake, canonical,
  sha256, LIMITS, MODEL } from '../archivist.mjs'

const U = 'Find existing research that would help Calrunian inhabitants rest naturally on a ledge or bench'
const BODY = '# Sit / Stand\nStatus: draft; not canon or validated motion.\nSource: two deliberations.\nIntent: sitting on a bench or ledge. Hypothesis: shared anchors generalize. Open: clip choice. Original reference A: gen 1. B: gen 2.'

test('terms drop grammar and asking words, keep order, cap at the limit', () => {
  assert.deepEqual(terms(U), ['calrunian', 'inhabitants', 'rest', 'naturally', 'ledge', 'bench'])
  assert.ok(terms('a b c d e f g h i j k l m n o p q r s t u v w x y z alpha beta gamma delta epsilon zeta eta theta iota').length <= LIMITS.terms)
})

test('variants are the whole, each term, then pairs, capped', () => {
  const v = variants(['a1', 'b2', 'c3'])
  assert.deepEqual(v, ['a1 b2 c3', 'a1', 'b2', 'c3', 'a1 b2', 'a1 c3', 'b2 c3'])
  assert.ok(variants(terms(U)).length <= LIMITS.searches)
})

test('an undertaking that names a record id is caught', () => {
  assert.equal(idTokens(U).length, 0)
  assert.ok(idTokens('read foundry-inheritance-001-sit-stand please').length > 0)
})

const fusedOf = ids => ids.map((id, i) => ({ id, fused: 1 / (i + 2), hits: [{ q: 'x', rank: i + 1 }] }))

test('commission, own paperwork, secondary and wrong kind are excluded; a clear leader is selected', () => {
  const docs = {
    commission: { kind: 'research', title: 'Workbench', body: `Use the phrase ${U} as the test.` },
    trial: { kind: 'research', strand: 'remote-box-foundry', title: 'Trial', body: 'ledge bench rest inhabitants' },
    pointer: { kind: 'research', title: 'Ledge bench notes', body: 'see primary for the ledge and bench' },
    primary: { kind: 'research', title: 'Sit on a ledge or bench', body: BODY },
    row: { kind: 'position', title: 'bench ledge', body: 'bench ledge' },
    other: { kind: 'research', title: 'Cardcraft art', body: 'a palette' },
  }
  const { rows, decision } = select(U, terms(U), fusedOf(Object.keys(docs)), docs)
  const by = Object.fromEntries(rows.map(r => [r.id, r.excluded ?? null]))
  assert.equal(by.commission, 'commission')
  assert.equal(by.trial, 'own-paperwork')
  assert.equal(by.pointer, 'secondary to primary')
  assert.equal(by.row, 'kind position')
  assert.equal(decision.verdict, 'selected')
  assert.equal(decision.id, 'primary')
})

test('an id is named only whole, never as part of a longer id or word', async () => {
  const { namesId } = await import('../archivist.mjs')
  assert.equal(namesId('see b for more', 'b'), true)
  assert.equal(namesId('a bench', 'b'), false)
  assert.equal(namesId('records/foundry-inheritance-001-sit-stand.md', 'foundry-inheritance-001-sit-stand'), true)
  assert.equal(namesId('foundry-inheritance-001-sit-stand-v2', 'foundry-inheritance-001-sit-stand'), false)
})

test('two records within 1.25x of each other make the operation abstain', () => {
  const docs = { a: { kind: 'research', title: 'ledge', body: '' }, b: { kind: 'research', title: 'bench', body: '' },
    c: { kind: 'research', title: 'nothing here', body: '' } }
  const { decision, live } = select(U, terms(U), fusedOf(['a', 'b', 'c']), docs)
  assert.equal(decision.verdict, 'abstain')
  assert.ok(live.length >= 2)
})

test('extract gives labeled passages that are exact slices of the body', () => {
  const f = extract(BODY)
  assert.deepEqual(f.map(x => x.label), ['Heading', 'Status', 'Source', 'Intent', 'Hypothesis', 'Open', 'Original reference A', 'B'])
  for (const x of f) assert.equal(BODY.slice(x.start, x.end), x.text)
})

test('the compact receipt fits the queue result and its seal recomputes', () => {
  const full = { operation: 'archivist-001', version: 1, ticketId: 't', commit: 'c'.repeat(40), codeSha256: 'x',
    undertakingSha256: sha256(U), terms: terms(U), calls: 36, decision: { verdict: 'selected', id: 'primary', selectedBy: 'lexical' },
    modelRun: null, modelTokens: 0, source: { id: 'primary', status: 'draft', bodySha256: sha256(BODY), bodyChars: BODY.length },
    fields: extract(BODY), gaps: ['record status is draft: not canon'], receiptSha256: 'f',
    candidates: Array.from({ length: 8 }, (_, i) => ({ id: `candidate-record-number-${i}-with-a-long-name`, score: 1.2345, covered: [] })) }
  const c = compact(full)
  assert.ok(JSON.stringify(c).length <= LIMITS.compactChars)
  const { receiptSha256, ...rest } = c
  assert.equal(sha256(canonical(rest)), receiptSha256)
})

const live = [{ id: 'one' }, { id: 'two' }]
const docs = { one: { title: 'One', body: 'ledge' }, two: { title: 'Two', body: 'bench' } }
const reply = content => async () => ({ ok: true, json: async () => ({ message: { content }, prompt_eval_count: 200, eval_count: 9, total_duration: 1e9 }) })

test('the model step refuses a non-loopback endpoint and a short-memory host before any call', async () => {
  let called = false
  const f = async () => { called = true }
  const a = await enumChoice({ undertaking: U, live, docs, model: 'm', ollama: 'https://ai.example.com', fetchImpl: f, freeBytes: 1e12 })
  assert.match(a.skipped, /loopback/)
  const b = await enumChoice({ undertaking: U, live, docs, model: 'm', ollama: 'http://127.0.0.1:11434', fetchImpl: f, freeBytes: MODEL.minFreeBytes - 1 })
  assert.match(b.skipped, /free memory/)
  assert.equal(called, false)
})

test('the model may only answer an offered id or none', async () => {
  const base = { undertaking: U, live, docs, model: 'm', ollama: 'http://127.0.0.1:11434', freeBytes: 1e12 }
  assert.equal((await enumChoice({ ...base, fetchImpl: reply('{"choice":"two"}') })).choice, 'two')
  assert.equal((await enumChoice({ ...base, fetchImpl: reply('{"choice":"none"}') })).choice, 'none')
  const bad = await enumChoice({ ...base, fetchImpl: reply('{"choice":"foundry-secret-record"}') })
  assert.equal(bad.choice, null)
  assert.ok(bad.invalid)
})

test('the store client refuses tools outside the allowlist, and hosts outside the Council', async () => {
  const call = mcpClient({ base: 'http://127.0.0.1:1', fetchImpl: async () => { throw Error('no network in tests') } })
  await assert.rejects(call('post_rows', {}), /not allowed/)
  await assert.rejects(call('post_board_docs', {}), /not allowed/)
  assert.throws(() => baseUrl({ BARS_URL: 'https://evil.example.com' }), /not an allowed/)
  assert.equal(baseUrl({}), 'https://bars-engine.vercel.app')
})

test('a whole undertaking against a fake store: lexical abstain, then the model choice is recorded with its tokens', async () => {
  const store = {
    search_research: ({ query }) => ({ records: ['a', 'b'].filter(id => query.includes(id === 'a' ? 'ledge' : 'bench') || query.split(' ').length > 2).map(id => ({ id })) }),
    find_records: () => ({ hits: [] }),
    read_rows: ({ ids }) => ({ docs: Object.fromEntries(ids.map(id => [id, { kind: 'research', status: 'draft', title: id === 'a' ? 'ledge' : 'bench', body: id === 'a' ? BODY : 'ledge and bench' }])) }),
    list_research_references: () => ({ references: [] }),
  }
  const log = []
  const call = async (name, args) => { log.push({ tool: name, args, sha256: '0'.repeat(64) }); return store[name](args) }
  const model = { choose: async ({ live }) => ({ model: 'm', offered: live.map(r => r.id), choice: 'a', promptTokens: 200, outputTokens: 9 }) }
  const r = await undertake({ ticketId: 't', undertaking: U, call, commit: null, codeSha256: 'x', log, model })
  assert.equal(r.decision.verdict, 'selected')
  assert.equal(r.decision.id, 'a')
  assert.equal(r.decision.selectedBy, 'model-enum:m')
  assert.equal(r.modelTokens, 209)
  assert.deepEqual(r.toolsUsed, ['find_records', 'list_research_references', 'read_rows', 'search_research'])
  for (const f of r.fields) assert.equal(BODY.slice(f.start, f.end), f.text)
})
