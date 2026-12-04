/**
 * Publish a browser-verify receipt and its stills through the doors the Council already reads. No new store, board,
 * database or queue (`.specify/specs/foundry-bridge-003`, FR-008 and FR-009).
 *
 *   - the stills, through MCP `put_picture`, under one round id, so `list_pictures {round}` and `read_picture {sha}`
 *     return them exactly as they return any other round's;
 *   - the run's record, through MCP `post_board_docs` into `records`, where `find_records` and `read_rows` find it;
 *   - the summary, through `POST /api/board/receipts`, on the `browser-receipts` board the merge gate already reads
 *     (`council/tools/browser_gate.py`).
 *
 * Called by `browser_verify.mjs --publish`; every call is skipped with a printed reason when the token is not here, so a
 * run that can verify but cannot publish still writes its local receipt and says so.
 */
import fs from 'node:fs'
import path from 'node:path'
import { mergeGateSummary } from './lib/receipt.mjs'

const BOARD = (process.env.BARS_ENGINE_URL || 'https://bars-engine.vercel.app').replace(/\/+$/, '')
const MAKER = 'foundry'
const ROUND_SUFFIX = 'browser-verify'

/**
 * One MCP tool call over Streamable HTTP. The answer is JSON when the server chooses JSON, and text/event-stream when it
 * chooses that; both are read here, and a tool error is thrown rather than swallowed.
 */
async function mcp(token, name, args) {
  const res = await fetch(`${BOARD}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
      'user-agent': 'bars-engine foundry browser-verify',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: `${name}-${Date.now()}`, method: 'tools/call', params: { name, arguments: args } }),
  })
  if (!res.ok) throw new Error(`MCP ${name} answered ${res.status}: ${(await res.text()).slice(0, 200)}`)

  const raw = await res.text()
  const payload = raw.trim().startsWith('{') ? raw : (raw.split('\n').filter(line => line.startsWith('data:')).pop() ?? '').slice(5)
  const answer = JSON.parse(payload)
  if (answer.error) throw new Error(`MCP ${name} refused: ${answer.error.message ?? JSON.stringify(answer.error)}`)

  const content = answer.result?.content ?? []
  const textPart = content.find(part => part.type === 'text')?.text
  const text = typeof textPart === 'string' ? textPart : JSON.stringify(answer.result ?? {})
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = { text }
  }
  if (answer.result?.isError) throw new Error(`MCP ${name} failed: ${String(parsed.text ?? text).slice(0, 300)}`)
  return parsed
}

/** The record's body: what ran, what it means, and how to fetch the evidence without reading this file. */
function bodyOf(receipt, round, pictures) {
  const lines = [
    `# ${receipt.title ?? receipt.id} — browser verify`,
    '',
    `Operation \`${receipt.registry}\`, ticket \`${receipt.ticketId}\`, commit \`${receipt.commit}\` on \`${receipt.branch ?? 'detached'}\`.`,
    '',
    `Verdict **${receipt.verdict}** (${receipt.counts.passed}/${receipt.counts.expected} assertions passed, ${receipt.counts.failed} failed, ${receipt.counts.skipped} skipped) in ${receipt.seconds}s, exit ${receipt.exitCode}. Deterministic: 0 model tokens.`,
    '',
    '## Isolation',
    '',
    `Database: ${receipt.isolation?.database ?? 'unknown'}. Base: ${receipt.isolation?.base ?? 'unknown'}. Hosted: ${receipt.isolation?.hosted ? 'yes' : 'no'}. One browser, ${receipt.isolation?.contexts ?? 0} contexts, one per journey and account.`,
    '',
    '## Evidence',
    '',
    `Round \`${round}\`. Read it with MCP \`list_pictures {"round":"${round}"}\`, then \`read_picture {"sha":"…"}\`.`,
    '',
    ...pictures.map(picture => `- ${picture.shot} (${picture.viewport ?? 'viewport'}) sha256 \`${picture.sha256}\`${picture.sha ? ` → stored \`${picture.sha}\`` : ''}`),
    '',
    '## Assertions',
    '',
    ...receipt.assertions.map(a => `- ${a.status === 'pass' ? 'pass' : a.status.toUpperCase()} \`${a.name}\` — ${a.detail ?? ''}`),
  ]
  if (receipt.diagnostics?.length) {
    lines.push('', '## Diagnostics', '', ...receipt.diagnostics.map(d => `- ${d.kind}${d.assertion ? ` (${d.assertion})` : ''}: ${d.detail}`))
  }
  lines.push('', `Receipt fingerprint \`${receipt.outputSha256}\`.`)
  return lines.join('\n')
}

export async function publish({ receipt, out, log = console.log }) {
  const token = process.env.COUNCIL_MENU_TOKEN ?? ''
  const round = `${receipt.id}-${receipt.commit.slice(0, 7)}-${ROUND_SUFFIX}`
  const published = { ok: false, board: BOARD, round, pictures: [], record: null, receipt: null }

  if (!token) {
    published.why = 'no COUNCIL_MENU_TOKEN here, so nothing was published; the local receipt stands'
    log(published.why)
    return { published }
  }

  /* The stills, one put_picture each, under this run's round id. */
  for (const item of receipt.evidence ?? []) {
    const file = path.join(out, item.shot)
    if (!fs.existsSync(file)) {
      log(`  skipped ${item.shot}: not on disk`)
      continue
    }
    try {
      const stored = await mcp(token, 'put_picture', {
        data: fs.readFileSync(file).toString('base64'),
        type: 'image/png',
        round,
        maker: MAKER,
      })
      item.stored = { sha: stored.sha ?? null, url: stored.url ?? null }
      published.pictures.push({ shot: item.shot, sha256: item.sha256, sha: stored.sha ?? null, url: stored.url ?? null })
      log(`  published ${item.shot} as ${stored.sha ?? 'a picture with no sha'}`)
    } catch (e) {
      log(`  published nothing for ${item.shot}: ${String(e.message).split('\n')[0]}`)
    }
  }

  /* Read them back through the same MCP door, so "the evidence is retrievable" is checked, not assumed. */
  let retrievable = null
  try {
    const listed = await mcp(token, 'list_pictures', { round })
    const shas = new Set((listed.pictures ?? []).map(p => String(p.sha)))
    const missing = published.pictures.filter(p => p.sha && !shas.has(String(p.sha)))
    retrievable = { ok: missing.length === 0, count: shas.size, missing: missing.map(p => p.shot) }
    log(retrievable.ok
      ? `  list_pictures ${round} returns every still (${retrievable.count})`
      : `  list_pictures ${round} is missing ${retrievable.missing.join(', ')}`)
  } catch (e) {
    retrievable = { ok: false, why: String(e.message).split('\n')[0] }
    log(`  could not read the round back: ${retrievable.why}`)
  }
  published.retrievable = retrievable

  /* The record, so a reader who was not here can find what ran and where its evidence is. */
  const docId = `foundry-browser-verify-${receipt.id}-${receipt.commit.slice(0, 7)}`
  try {
    await mcp(token, 'post_board_docs', {
      docs: [{
        collection: 'records',
        docId,
        mode: 'set',
        data: {
          title: `${receipt.title ?? receipt.id} — browser verify (${receipt.verdict})`,
          kind: 'research',
          status: 'draft',
          strand: 'remote-box-foundry',
          ticketId: receipt.ticketId,
          operation: receipt.registry,
          commit: receipt.commit,
          round,
          verdict: receipt.verdict,
          counts: receipt.counts,
          outputSha256: receipt.outputSha256,
          body: bodyOf(receipt, round, published.pictures),
        },
      }],
    })
    published.record = docId
    log(`  record ${docId}`)
  } catch (e) {
    log(`  record not written: ${String(e.message).split('\n')[0]}`)
  }

  /* The summary the merge gate reads, on the board it already reads: the four numbers it has always taken, plus the
     fields this operation adds. A refused or errored run is posted too, so a failure leaves a reason. */
  try {
    const summary = mergeGateSummary(receipt)
    const res = await fetch(`${BOARD}/api/board/receipts`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'user-agent': 'bars-engine foundry browser-verify',
      },
      body: JSON.stringify(summary),
    })
    if (!res.ok) throw new Error(`answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
    published.receipt = { ok: true, posted: await res.json().catch(() => null) }
    log(`  receipt for ${receipt.commit.slice(0, 9)} posted`)
  } catch (e) {
    published.receipt = { ok: false, why: String(e.message).split('\n')[0] }
    log(`  receipt not posted: ${published.receipt.why}`)
  }

  published.ok = Boolean(published.receipt?.ok)
  return { published }
}
