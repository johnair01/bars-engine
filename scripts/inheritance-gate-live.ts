/**
 * Run the inheritance gate (src/lib/work/inheritance-gate.ts, the same code the MCP boundaries call) against the
 * production store, read only: records through the board MCP's read_rows, live shas through read_live_file, the asset
 * registry as served, pictures by their stills link. It writes nothing anywhere.
 *
 *   npx tsx scripts/inheritance-gate-live.ts pin <artifactType>                 print the pin compiled from the live store
 *   npx tsx scripts/inheritance-gate-live.ts check <game> <submission.json> <file ...>
 *        check a submission against the produced artifact: `live:<game>/<file>` reads the served bytes, any other
 *        argument is a local file published as <game>/<basename>. Node needs NODE_USE_ENV_PROXY=1 behind a proxy.
 *
 * In a Claude cloud thread the egress proxy adds the council token; elsewhere set COUNCIL_MENU_TOKEN.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { checkInheritance, compileForGame, compileInheritance, glbAnimationNames, refusalText, sha256, type InheritanceReader } from '../src/lib/work/inheritance-gate'

const BASE = process.env.BARS_URL ?? 'https://bars-engine.vercel.app'

async function tool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const r = await fetch(`${BASE}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
    ...(process.env.COUNCIL_MENU_TOKEN ? { authorization: `Bearer ${process.env.COUNCIL_MENU_TOKEN}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
  const j = await r.json() as { result?: { isError?: boolean; content?: { text?: string }[] } }
  if (!j.result || j.result.isError) return null
  try { return JSON.parse(j.result.content?.[0]?.text ?? 'null') } catch { return null }
}

let registry: { assets: { id: string; revisions: { sha: string; path?: string }[] }[] } | null = null
export const liveReader: InheritanceReader = {
  async record(id) {
    const d = (await tool('read_rows', { ids: [id], collection: 'records' }))?.docs as Record<string, { body?: unknown }> | undefined
    return typeof d?.[id]?.body === 'string' ? { body: d[id].body as string } : null
  },
  async liveSha(path) { return ((await tool('read_live_file', { path })) as { sha?: string } | null)?.sha ?? null },
  async assetPath(ref) {
    const m = /^uaf:([a-z0-9][a-z0-9._-]*)@([0-9a-f]{64})$/.exec(ref)
    if (!m) return null
    registry ??= await (await fetch(`${BASE}/live/asset-foundry/registry.json`)).json()
    const rev = registry!.assets.find((a) => a.id === m[1])?.revisions.find((r) => r.sha === m[2])
    return rev ? rev.path ?? '' : null
  },
  async assetClips(ref) {
    const path = await liveReader.assetPath(ref)
    if (!path) return null
    const r = await fetch(`${BASE}${path}?v=${ref.split('@')[1]}`)
    if (!r.ok) return null
    const bytes = new Uint8Array(await r.arrayBuffer())
    return sha256(bytes) === ref.split('@')[1] ? glbAnimationNames(bytes) : null
  },
  async picture(sha) {
    for (const ext of ['png', 'jpg', 'webp']) if ((await fetch(`${BASE}/board/stills/sha/${sha}.${ext}`, { method: 'HEAD' })).ok) return true
    return false
  },
}

async function main() {
  const [cmd, a, b, ...rest] = process.argv.slice(2)
  if (cmd === 'pin') {
    console.log(JSON.stringify(await compileInheritance({ artifactType: a }, liveReader), null, 1))
    return
  }
  if (cmd === 'check') {
    const c = await compileForGame(a, liveReader)
    if (!c.ok || !c.pin) throw new Error(c.ok ? `${a} is not a governed game` : c.error)
    const sub = b ? JSON.parse(readFileSync(b, 'utf8')) : {}
    const produced: { path: string; text: string }[] = []
    for (const f of rest) {
      if (!f.startsWith('live:')) { produced.push({ path: `${a}/${basename(f)}`, text: readFileSync(f, 'utf8') }); continue }
      const t = (await tool('read_live_file', { path: f.slice(5) })) as { text?: string } | null
      if (typeof t?.text !== 'string') throw new Error(`${f}: not served`)
      produced.push({ path: f.slice(5), text: t.text })
    }
    const r = await checkInheritance(c.pin, sub, produced, liveReader)
    console.log(JSON.stringify({ pinDigest: c.pin.manifestDigest, produced: r.produced, tiers: r.tiers, admissible: r.admissible }, null, 1))
    console.log(r.admissible ? 'ADMISSIBLE (awaiting author qualification)' : refusalText(r))
    process.exitCode = r.admissible ? 0 : 3
    return
  }
  console.error('usage: pin <artifactType> | check <game> <submission.json> [files...]')
  process.exitCode = 2
}

main().catch((e) => { console.error(e); process.exitCode = 1 })
