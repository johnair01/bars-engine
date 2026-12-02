// Independent oracle for archivist-001. It shares no code with archivist.mjs: its own store client, its own hashing,
// its own reading of the record. Only the evaluator knows the expected record; the worker never sees it.
//
//   node tools/foundry/ops/archivist_oracle.mjs --ticket <id> --expect <record id> --undertaking-file <path>
//   node tools/foundry/ops/archivist_oracle.mjs --receipt <compact.json> --expect <record id> --undertaking-file <path>
//
// With --ticket it reads the ticket from the Council queue (lane calrunian) and also checks who claimed it and that
// it is done. Prints one JSON verdict; exit 0 when every check passes, 1 otherwise.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const BASE = 'https://bars-engine.vercel.app'
const h = s => createHash('sha256').update(s, 'utf8').digest('hex')
const canon = v => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v)

async function tool(name, args) {
  const r = await fetch(`${BASE}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(process.env.COUNCIL_MENU_TOKEN ? { authorization: `Bearer ${process.env.COUNCIL_MENU_TOKEN}` } : {}) },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
  if (!r.ok) throw Error(`${name}: ${r.status}`)
  return JSON.parse((await r.json()).result.content[0].text)
}

export async function judge({ receipt, expect, undertaking, ticket }) {
  const checks = []
  const ok = (name, pass, detail) => checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) })
  const { receiptSha256, ...unsealed } = receipt
  ok('receipt seal recomputes', h(canon(unsealed)) === receiptSha256)
  ok('operation is archivist-001', receipt.operation === 'archivist-001')
  ok('undertaking hash matches the text submitted', receipt.undertakingSha256 === h(undertaking))
  ok('undertaking names no record id', !/\b[a-z0-9]+(?:[-_][a-z0-9]+){2,}\b/i.test(undertaking) && !undertaking.includes(expect))
  ok('verdict is selected', receipt.verdict === 'selected', receipt.verdict)
  ok('selected record is the expected one', receipt.selected === expect, receipt.selected)
  // Discovery: the expected record must be a direct hit of a search on the receipt's own terms, not a pointer.
  let direct = null
  for (const q of [receipt.terms.join(' '), ...receipt.terms]) {
    const r = await tool('search_research', { query: q, limit: 8 })
    if ((r.records ?? []).some(x => x.id === expect)) { direct = q; break }
  }
  if (!direct) for (let i = 0; i < receipt.terms.length && !direct; i++) for (let j = i + 1; j < receipt.terms.length; j++) {
    const q = `${receipt.terms[i]} ${receipt.terms[j]}`
    const r = await tool('search_research', { query: q, limit: 8 })
    if ((r.records ?? []).some(x => x.id === expect)) { direct = q; break }
  }
  ok('expected record is a direct search hit on the receipt terms', direct, direct)
  // Source fidelity, read independently.
  const doc = (await tool('read_rows', { collection: 'records', ids: [expect] })).docs?.[expect]
  ok('record readable', !!doc)
  if (doc && receipt.source) {
    ok('body hash matches the store', h(doc.body) === receipt.source.bodySha256)
    ok('body length matches', doc.body.length === receipt.source.bodyChars)
    ok('status reported as stored', (doc.status ?? null) === receipt.source.status, doc.status)
    const bad = (receipt.fields ?? []).filter(([label, s, e, h12]) => {
      const text = doc.body.slice(s, e)
      return h(text).slice(0, 12) !== h12 || !(label === 'Heading' ? text.startsWith('#') : text.startsWith(`${label}:`))
    })
    ok('every field is an exact slice of the stored body', (receipt.fields ?? []).length > 0 && bad.length === 0,
      bad.map(f => f[0]))
    const notCanon = !['canon', 'accepted'].includes(doc.status)
    ok('a draft is not reported as canon', !notCanon || (receipt.gaps ?? []).some(g => /not canon/.test(g)))
    ok('no completed proof is claimed for the record', !(receipt.gaps ?? []).some(g => /proof (passed|complete)/i.test(g)))
  }
  ok('model tokens agree with the selector', receipt.selectedBy === 'lexical' ? receipt.modelTokens === 0
    : /^model-enum:/.test(receipt.selectedBy ?? '') ? receipt.modelTokens > 0 : false, receipt.selectedBy)
  if (ticket) {
    ok('ticket is done', ticket.state === 'done', ticket.state)
    ok('claimed by the box', /^box: /.test(ticket.claimedBy ?? ''), ticket.claimedBy)
    ok('receipt names this ticket', receipt.ticketId === ticket.id)
  }
  return { oracle: 'archivist-001-oracle', expect, pass: checks.every(c => c.pass), checks }
}

const arg = (a, k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null }
if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2)
  const expect = arg(a, '--expect'), uf = arg(a, '--undertaking-file')
  let receipt, ticket = null
  if (arg(a, '--ticket')) {
    const id = arg(a, '--ticket')
    const r = await fetch(`${BASE}/api/work/tickets?lane=calrunian`)
    ticket = ((await r.json()).tickets ?? []).find(t => t.id === id)
    if (!ticket) { console.log(JSON.stringify({ pass: false, why: 'ticket not found in lane calrunian' })); process.exit(1) }
    receipt = JSON.parse(ticket.result)
  } else receipt = JSON.parse(readFileSync(arg(a, '--receipt'), 'utf8'))
  const v = await judge({ receipt, expect, undertaking: readFileSync(uf, 'utf8').trim(), ticket })
  console.log(JSON.stringify(v, null, 2))
  process.exitCode = v.pass ? 0 : 1
}
