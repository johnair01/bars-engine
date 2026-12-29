/**
 * Universal Asset Foundry tools of the board's MCP server (src/lib/live/asset-foundry.ts). Three tools, so an agent
 * in any environment finds an asset, pins its exact revision with the graph it needs, and registers what it made.
 * A variation is a registration of kind `variation` whose spec names its base ref and what changed, so composing a
 * variation needs no fourth tool. resolve_reference also answers a `uaf:` ref.
 */
import 'server-only'
import { db } from '@/lib/db'
import { liveUnderTicket } from '@/lib/board/edges'
import { writeEdges } from '@/lib/board/edges-db'
import { instantiateEnvironment, KERNELS } from '@/lib/live/environments'
import { ticketLock } from '@/lib/live/ticket-lock'
import { KINDS, listAssets, readRegistry, registerAsset, resolveRef, revisionUrl, type RegisterInput } from '@/lib/live/asset-foundry'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (value: unknown, isError = false): Result => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], isError })
const bad = (m: string) => out(m, true)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined)

export const ASSET_FOUNDRY_TOOLS = [
  { name: 'list_assets', title: 'List and search the Universal Asset Foundry',
    description: 'List registered assets (characters, bodies, heads, hair, objects, architecture, materials, animations, spirits, UI, audio, recipes, variations) with each pinned ref `uaf:<id>@<sha256>`, kind, label, revision count, qualification and whether a Drive backup is recorded. Filter by kind and by words (every word must match id, label, tags or provenance).',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: [...KINDS] }, q: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 500 } } },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'resolve_asset', title: 'Resolve an exact asset revision',
    description: 'Answer one pinned ref (or an id, which pins its current revision) with every revision it depends on, depth first: each one\'s kind, sha256, size, the URL that serves exactly those bytes (`?v=<sha>`), its spec, provenance, custody (store and Drive) and qualification evidence. An environment loads this list and checks each hash.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      ref: { type: 'string', description: '`uaf:<id>@<sha256>`, or a bare id for its current revision.' } }, required: ['ref'] },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'register_asset', title: 'Register a manufactured asset or a new revision',
    description: 'Add an asset, or a new immutable revision of one, to the registry. Give `path` (a /live/<game>/<file> the asset already lives at; the server hashes the bytes itself, or the history entry `sha` names) or `spec` (a composed revision: its refs must be registered; its sha is SHA-256 of the canonical spec). A variation is kind `variation` with spec {base, ...changes}. Earlier revisions are never edited. Publish the bytes first with put_live_files, and deposit originals with foundry_file_* and name them under custody.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      id: { type: 'string' }, kind: { type: 'string', enum: [...KINDS] }, label: { type: 'string' },
      path: { type: 'string' }, sha: { type: 'string', pattern: '^[0-9a-f]{64}$' }, spec: { type: 'object' },
      imports: { type: 'object', description: 'For a code file: relative import specifier -> pinned ref of the file it names.' },
      provenance: { type: 'object' }, custody: { type: 'object', description: '{store, drive: {fileId, url, sha256}, foundryFile}' },
      qualification: { type: 'object', description: '{status, record, scope}' }, compat: { type: 'object' },
      tags: { type: 'array', items: { type: 'string' } }, note: { type: 'string' }, by: { type: 'string' } },
      required: ['id', 'kind', 'label'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'instantiate_environment', title: 'Instantiate an environment from the kernel',
    description: 'Publish a playable environment from a composition manifest on the Environment Kernel: map (bounds, ground material, spawn), player body, buildings, objects, residents (identity + body + story binding) and story graphs, every asset named by a pinned `uaf:` ref. An unresolved ref is refused. It writes /live/<environment>/composition.json and the kernel page, and answers the playable URL, resolved dependencies and a receipt. An existing environment needs `replaces` set to its current composition sha.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      environment: { type: 'string', description: 'The environment id: lowercase letters, digits and dashes.' },
      composition: { type: 'object', description: 'The manifest (schema env-kernel-0.1).' },
      kernel: { type: 'string', enum: Object.keys(KERNELS) }, replaces: { type: 'string', pattern: '^[0-9a-f]{64}$' }, title: { type: 'string' }, by: { type: 'string' }, ticket: { type: 'string', description: 'The open ticket it serves; required.' } },
      required: ['environment', 'composition'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
] as const

export async function callAssetFoundryTool(name: string, args: Record<string, unknown>, who = 'mcp'): Promise<Result | null> {
  try {
    if (name === 'list_assets') {
      const { registry, sha } = await readRegistry()
      return out({ registry: { path: 'asset-foundry/registry.json', sha }, assets: listAssets(registry, { kind: str(args.kind), q: str(args.q), limit: typeof args.limit === 'number' ? args.limit : undefined }) })
    }
    if (name === 'resolve_asset') return out(await resolveAssetAnswer(str(args.ref) ?? ''))
    if (name === 'instantiate_environment') {
      const lock = await ticketLock(name, [`${str(args.environment) ?? ''}/composition.json`], args.ticket,
        (id) => db.workTicket.findUnique({ where: { id }, select: { id: true, state: true } }))
      if (!lock.ok) return bad(lock.error)
      const r = await instantiateEnvironment({ environment: str(args.environment) ?? '', composition: obj(args.composition) ?? {}, kernel: str(args.kernel), replaces: str(args.replaces), title: str(args.title) }, who, lock.ticket)
      const link = r.ok ? liveUnderTicket(`${r.environment}/index.html`, lock.ticket) : null
      if (link) try { await writeEdges(db, [link], 'live') } catch { /* the environment is live */ }
      return out(r, !r.ok)
    }
    if (name === 'register_asset') {
      const input = { ...args, spec: obj(args.spec), imports: obj(args.imports) } as unknown as RegisterInput
      return out(await registerAsset(input, who))
    }
  } catch (e) { return bad(e instanceof Error ? e.message : String(e)) }
  return null
}

export async function resolveAssetAnswer(raw: string) {
  const { registry, sha } = await readRegistry()
  let ref = raw.trim()
  if (!ref.startsWith('uaf:')) { const a = registry.assets.find(x => x.id === ref); if (!a) throw new Error(`asset not registered: ${ref}`); ref = `uaf:${a.id}@${a.current}` }
  const graph = resolveRef(registry, ref)
  return { ref, registry: { path: 'asset-foundry/registry.json', sha }, resolver: '/live/asset-foundry/resolver.js',
    graph: graph.map(({ ref: r, asset, rev }) => ({ ref: r, kind: asset.kind, label: asset.label, current: asset.current === rev.sha,
      sha256: rev.sha, size: rev.size ?? null, url: revisionUrl(rev), spec: rev.spec ?? null, imports: rev.imports ?? null,
      provenance: asset.provenance ?? null, custody: asset.custody ?? null, qualification: asset.qualification ?? null, compat: asset.compat ?? null })) }
}
