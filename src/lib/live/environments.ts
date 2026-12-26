/**
 * Environment Kernel instantiation (council record environment-kernel-001; ticket cmxhw9qe202772oehdsh77nbj).
 * An environment is a composition manifest plus the kernel's page: `/live/<env>/composition.json` and
 * `/live/<env>/index.html`, written into the live store. Every `uaf:` ref in the manifest must resolve in the asset
 * registry, so a published environment never names an asset nobody can load. A second instantiate of the same id must
 * name the composition revision it replaces (optimistic concurrency), and the live store keeps every earlier revision.
 */
import { canon, readRegistry, resolveRef, revisionUrl, sha256 } from '@/lib/live/asset-foundry'
import { liveUrl, putLiveFile, readLiveFile } from '@/lib/live/store'

export const KERNELS: Record<string, { schema: string; page: string }> = {
  '0.1': { schema: 'env-kernel-0.1', page: 'env-kernel/0.1/page.html' },
}
const ENV_ID = /^[a-z0-9][a-z0-9-]{2,63}$/
const RESERVED = new Set(['asset-foundry', 'env-kernel'])

export function refsIn(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') { if (v.startsWith('uaf:')) out.push(v) }
  else if (Array.isArray(v)) v.forEach(x => refsIn(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach(x => refsIn(x, out))
  return out
}

export type InstantiateInput = { environment: string; composition: Record<string, unknown>; kernel?: string; replaces?: string; title?: string }

export async function instantiateEnvironment(input: InstantiateInput, by: string, ticket?: string) {
  const env = (input.environment ?? '').trim()
  if (!ENV_ID.test(env) || RESERVED.has(env)) throw new Error('environment must be 3-64 lowercase letters, digits or dashes, and not a reserved name')
  const kv = input.kernel ?? '0.1', kernel = KERNELS[kv]
  if (!kernel) throw new Error(`kernel ${kv} is not offered; offered: ${Object.keys(KERNELS).join(', ')}`)
  const comp = { ...input.composition, environment: env } as Record<string, unknown>
  if (comp.schema !== kernel.schema) throw new Error(`composition.schema must be ${kernel.schema}`)
  for (const k of ['map', 'player', 'kernel']) if (!comp[k]) throw new Error(`composition.${k} is required`)
  const title = String(input.title ?? comp.title ?? env).replace(/[<>&"]/g, '')
  comp.title = title

  // validation: every ref resolves, with its whole graph
  const { registry, sha: registrySha } = await readRegistry()
  const refs = [...new Set(refsIn(comp))], unresolved: { ref: string; error: string }[] = [], graph = new Map<string, { ref: string; kind: string; sha: string; url: string | null }>()
  for (const r of refs) {
    try { for (const g of resolveRef(registry, r)) graph.set(g.ref, { ref: g.ref, kind: g.asset.kind, sha: g.rev.sha, url: revisionUrl(g.rev) }) }
    catch (e) { unresolved.push({ ref: r, error: e instanceof Error ? e.message : String(e) }) }
  }
  if (unresolved.length) return { ok: false, environment: env, unresolved, refs: refs.length }

  // concurrency: an existing environment changes only when the caller names the composition it replaces
  const prev = await readLiveFile(`${env}/composition.json`)
  if (prev) { await prev.body.cancel().catch(() => undefined) }
  if (prev && input.replaces !== prev.entry.sha) throw new Error(`${env} exists at composition ${prev.entry.sha.slice(0, 12)}; pass replaces with that sha to publish a new revision`)
  const page = await readLiveFile(kernel.page)
  if (!page) throw new Error(`kernel page ${kernel.page} is not live`)
  const html = (await new Response(page.body).text()).replace(/%TITLE%/g, title)
  const text = JSON.stringify(comp, null, 1) + '\n'
  const c = await putLiveFile(`${env}/composition.json`, new TextEncoder().encode(text), by, ticket)
  const p = await putLiveFile(`${env}/index.html`, new TextEncoder().encode(html), by, ticket)
  return { ok: true, environment: env, url: liveUrl(`${env}/index.html`), kernel: kv, composition: { sha: c.sha, canon: sha256(Buffer.from(canon(comp), 'utf8')), previous: c.previous },
    page: { sha: p.sha }, registry: registrySha, refs: refs.length, resolved: [...graph.values()],
    validation: { refsResolved: true, browserCheck: 'the page re-hashes every revision it loads and refuses drift; window.__env.receipt() reports it' } }
}
