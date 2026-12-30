/**
 * Where the inheritance gate (inheritance-gate.ts) meets the existing MCP execution boundaries. Nothing here schedules,
 * dispatches or stores on its own: it reads the store the tools already read and answers allow or refuse.
 *
 *   post_ticket        an artifactType pins the profile's sources into basis.inheritance (beside the manifest it extends)
 *   chatgpt_complete   a pinned ticket finishes only with evidence.inheritance that passes the gate
 *   close_ticket       a pinned ticket cannot be closed around the gate: it needs the admissible receipt complete wrote
 *   put_live_files     a governed game's canonical files publish only with a passing submission; `<game>/candidate/` is
 *                      exploratory and publishes freely, but is never admissible for a look
 *   post_rows          a row that names a governed game's live page (an author look, a qualification request) is refused
 *                      unless the game's inheritance receipt is admissible and still matches the served bytes
 *
 * The boundary this cannot reach: anything published or shown outside these tools (a native ChatGPT canvas or image, a
 * file sent in chat, a page hosted elsewhere). Those are never canonical and never admissible here, and the gate says so
 * rather than claiming to prevent them.
 */
import { latestDoc } from '@/lib/board/store'
import { readPictureBytes } from '@/lib/board/picture-store'
import { liveManifest, readLiveFile, readLiveRevision } from '@/lib/live/store'
import { readRegistry } from '@/lib/live/asset-foundry'
import { declaresUI, profileForGame, type Selectors } from './inheritance-requirements'
import {
  RECEIPT_FILE, checkInheritance, compileForGame, compileInheritance, gameOf, glbAnimationNames, isCandidatePath, refusalText,
  type InheritanceReader, type Pin, type Receipt, type Submission,
} from './inheritance-gate'

export function serverReader(): InheritanceReader {
  return {
    async record(id) {
      const d = await latestDoc('council', 'records', id)
      const body = d && typeof d.body === 'string' ? d.body : null
      return body === null ? null : { body }
    },
    async liveSha(path) { return (await liveManifest(true)).files[path]?.sha ?? null },
    async assetPath(ref) {
      const m = /^uaf:([a-z0-9][a-z0-9._-]*)@([0-9a-f]{64})$/.exec(ref)
      if (!m) return null
      const { registry } = await readRegistry()
      const rev = registry.assets.find((a) => a.id === m[1])?.revisions.find((r) => r.sha === m[2])
      return rev ? rev.path ?? '' : null
    },
    async assetClips(ref) {
      // The pinned revision's own bytes (readLiveRevision), so a later republish of the path cannot change the answer.
      const m = /^uaf:([a-z0-9][a-z0-9._-]*)@([0-9a-f]{64})$/.exec(ref)
      if (!m) return null
      const { registry } = await readRegistry()
      const path = registry.assets.find((a) => a.id === m[1])?.revisions.find((r) => r.sha === m[2])?.path
      if (!path?.startsWith('/live/')) return null
      const got = await readLiveRevision(path.slice('/live/'.length), m[2])
      return got ? glbAnimationNames(new Uint8Array(await new Response(got.body).arrayBuffer())) : null
    },
    async picture(sha) { return !!(await readPictureBytes(sha)) },
    conformanceKey() { return process.env.BOX_RECEIPT_KEY },
    // Shadow until CONTRACT_CONFORMANCE=enforce: no box receipts exist yet, so enforcing on deploy would stall every character ticket.
    conformanceMode() { return process.env.CONTRACT_CONFORMANCE === 'enforce' ? 'enforce' : 'shadow' },
  }
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined)

// Inspect actual HTML rather than identifying UI by a project's name alone.
// Static reference documents and scripts in isolation are not player surfaces.
function playerPage(file: { path: string; text?: string }) {
  if (!/[.]html?$/i.test(file.path) || !file.text) return false
  const html = file.text.replace(/<!--[\s\S]*?-->/g, '')
  return /<canvas\b/i.test(html) || (/<script\b|\bon(?:click|pointerdown)\s*=/i.test(html)
    && /<(?:button|dialog|select|input)\b|\bcreateElement\(\s*['"](?:button|canvas)['"]/i.test(html))
}

/** post_ticket: the selectors a ticket names, pinned. A declared player output also selects a UI pin. */
export async function pinForTicket(a: Record<string, unknown>, reader = serverReader()):
  Promise<{ ok: true; inheritance?: { pin: Pin } } | { ok: false; error: string }> {
  const goal = a.goal ?? (a as { contract?: { goal?: unknown } }).contract?.goal
  const sel: Selectors = { artifactType: str(a.artifactType), campaign: str(a.campaign), goal: str(goal), quest: str(a.quest), move: str(a.move) }
  if (!sel.artifactType && declaresUI(a.brief, a.done ?? (a.contract as { done?: unknown })?.done))
    sel.artifactType = 'ui-surface'
  if (!sel.artifactType) return { ok: true }
  const c = await compileInheritance(sel, reader)
  if (!c.ok) return c
  return c.pin ? { ok: true, inheritance: { pin: c.pin } } : { ok: true }
}

export const pinOf = (basis: unknown): Pin | null =>
  ((basis as { inheritance?: { pin?: Pin } } | null)?.inheritance?.pin) ?? null

async function liveTexts(paths: string[]): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = []
  for (const p of paths.slice(0, 40)) {
    const got = await readLiveFile(p)
    if (got) out.push({ path: p, text: await new Response(got.body).text() })
  }
  return out
}

export type InheritanceEvidence = Submission & { files?: string[] }

/** chatgpt_complete: the gate over the published files the evidence names, read from the live store, never from the claim. */
export async function gateCompletion(basis: unknown, ev: InheritanceEvidence | undefined, reader = serverReader()):
  Promise<{ ok: true; receipt: Receipt | null } | { ok: false; error: string; receipt?: Receipt }> {
  const pin = pinOf(basis)
  if (!pin) return { ok: true, receipt: null }
  if (!ev || typeof ev !== 'object')
    return { ok: false, error: `inheritance-missing: this ticket pins ${pin.requirements.length} requirement(s) (${pin.requirements.join(', ')}); complete needs evidence.inheritance {receiver, manifestDigest, sources, bindings, runtime, artDirection, files}. inheritance_check answers what is missing before you try.` }
  const files = Array.isArray(ev.files) ? ev.files.filter((f): f is string => typeof f === 'string') : []
  if (files.some(isCandidatePath)) return { ok: false, error: 'inheritance-missing: candidate files cannot qualify a ticket.' }
  const produced = await liveTexts(files)
  const r = await checkInheritance(pin, ev, produced, reader)
  return r.admissible ? { ok: true, receipt: r } : { ok: false, error: refusalText(r), receipt: r }
}

/** close_ticket: a pinned ticket closes only after complete wrote an admissible receipt. */
export function closeRefusal(basis: unknown): string | null {
  const pin = pinOf(basis)
  if (!pin) return null
  const r = (basis as { inheritance?: { receipt?: Receipt } }).inheritance?.receipt
  return r?.admissible && r.pinDigest === pin.manifestDigest ? null
    : `inheritance-missing: this ticket pins ${pin.requirements.join(', ')}. close_ticket cannot finish it around the gate; finish it with chatgpt_complete and evidence.inheritance, or answer inheritance_check's list first.`
}

/**
 * put_live_files: which of these files a governed game refuses, and the receipt to write when they pass. Candidate paths
 * pass untouched. The gate reads the incoming bytes and the game's other served text files together.
 */
export async function gatePublication(files: { path: string; text?: string }[], ev: InheritanceEvidence | undefined, reader = serverReader()):
  Promise<{ ok: true; receipts: { game: string; receipt: Receipt }[] } | { ok: false; error: string }> {
  const games = [...new Set(files.filter((f) => !isCandidatePath(f.path) && !f.path.endsWith('/' + RECEIPT_FILE)).map((f) => gameOf(f.path)))]
    .filter((g) => profileForGame(g) || files.some(f => gameOf(f.path) === g && !isCandidatePath(f.path) && playerPage(f)))
  if (files.some((f) => f.path.endsWith('/' + RECEIPT_FILE)))
    return { ok: false, error: `${RECEIPT_FILE} is written by the gate, never by a caller` }
  const receipts: { game: string; receipt: Receipt }[] = []
  for (const game of games) {
    const c = profileForGame(game) ? await compileForGame(game, reader) : await compileInheritance({ artifactType: 'ui-surface' }, reader)
    if (!c.ok) return { ok: false, error: c.error }
    if (!c.pin) continue
    if (!ev || typeof ev !== 'object')
      return { ok: false, error: `inheritance-missing: ${game} is a governed game (${c.pin.profiles.join(', ')}). Publish exploratory work under ${game}/candidate/, or send inheritance {receiver, manifestDigest: ${c.pin.manifestDigest}, sources, bindings, runtime, artDirection}. Use inheritance_check with game "${game}" and produced HTML for the full list.` }
    const incoming = files.filter((f) => gameOf(f.path) === game && typeof f.text === 'string' && !isCandidatePath(f.path)) as { path: string; text: string }[]
    const served = Object.keys((await liveManifest(true)).files).filter((p) => gameOf(p) === game && !isCandidatePath(p)
      && /\.(html|js|mjs|json|css)$/.test(p) && !p.endsWith('/' + RECEIPT_FILE) && !incoming.some((f) => f.path === p))
    const produced = [...incoming, ...(await liveTexts(served))]
    const r = await checkInheritance(c.pin, ev, produced, reader)
    if (!r.admissible) return { ok: false, error: `${game}: ${refusalText(r)}` }
    receipts.push({ game, receipt: r })
  }
  return { ok: true, receipts }
}

const LIVE_URL = /\/live\/([a-z0-9][a-z0-9._-]*)\/([^\s"'<>)?#]*)/g

/** post_rows: a row naming a governed page must find that game's admissible receipt still matching what is served. */
export async function lookRefusal(data: unknown): Promise<string | null> {
  const text = JSON.stringify(data ?? {})
  const named: RegExpMatchArray[] = []
  const checked = new Set<string>()
  for (const m of text.matchAll(LIVE_URL)) {
    if (profileForGame(m[1])) { named.push(m); continue }
    const path = m[1] + '/' + (m[2] || 'index.html')
    if (!/[.]html?$/i.test(path) || checked.has(path)) continue
    checked.add(path)
    if (checked.size > 40) return 'inheritance-missing: split this look into sets of at most 40 pages.'
    if (isCandidatePath(path)) return 'inheritance-missing: a candidate page is exploratory and cannot be submitted for qualification.'
    if ((await liveTexts([path])).some(playerPage)) named.push(m)
  }
  if (!named.length) return null
  if (named.some((m) => m[2].startsWith('candidate/')))
    return 'inheritance-missing: a candidate page is exploratory and cannot be put before the author. Publish it canonically through the gate first.'
  for (const game of [...new Set(named.map((m) => m[1]))]) {
    const got = await readLiveFile(`${game}/${RECEIPT_FILE}`)
    const r = got ? (JSON.parse(await new Response(got.body).text()) as Receipt) : null
    if (!r?.admissible) return `inheritance-missing: ${game} has no admissible inheritance receipt, so it cannot go to the author for qualification. Publish it through put_live_files with inheritance first.`
    const files = (await liveManifest(true)).files
    for (const m of named.filter(m => m[1] === game)) {
      const path = game + '/' + (m[2] || 'index.html')
      if (/[.]html?$/i.test(path) && !r.produced.some(p => p.path === path))
        return `inheritance-missing: ${path} is outside the published receipt.`
    }
    const drift = r.produced.filter((p) => files[p.path]?.sha !== p.sha).map((p) => p.path)
    if (drift.length) return `inheritance-missing: ${drift.join(', ')} changed after ${game} passed the gate; republish through the gate.`
  }
  return null
}

/** inheritance_check: the dry run. A ticket's pin, a game's, or one compiled from selectors; the files as served or as sent. */
export async function inheritanceCheck(args: Record<string, unknown>, ticketBasis: unknown, reader = serverReader(), brief?: string) {
  let pin: Pin | null = pinOf(ticketBasis)
  if (!pin && typeof args.game === 'string') { const c = await compileForGame(args.game, reader); if (!c.ok) return { error: c.error }; pin = c.pin }
  if (!pin && typeof args.artifactType === 'string') { const c = await pinForTicket(args, reader); if (!c.ok) return { error: c.error }; pin = c.inheritance?.pin ?? null }
  const sub = (args.submission ?? {}) as InheritanceEvidence
  const sent = Array.isArray(args.produced) ? (args.produced as { path?: unknown; text?: unknown }[])
    .filter((f) => typeof f?.path === 'string' && typeof f?.text === 'string').map((f) => ({ path: f.path as string, text: f.text as string })) : []
  const paths = Array.isArray(sub.files) ? sub.files.filter((f) => typeof f === 'string') : []
  if (!pin && !sent.length && !paths.length && typeof args.game === 'string' && /^[a-z0-9][a-z0-9._-]*$/.test(args.game))
    paths.push(args.game + '/index.html')
  const produced = sent.length ? sent : await liveTexts(paths)
  const done = (ticketBasis as { contract?: { done?: unknown } } | null)?.contract?.done
  if (!pin && (declaresUI(brief, done) || produced.some(playerPage))) {
    const c = await compileInheritance({ artifactType: 'ui-surface' }, reader)
    if (!c.ok) return { error: c.error }
    pin = c.pin
  }
  if (!pin) return { governed: false, note: 'No profile governs this ticket, game or artifact type: nothing is pinned.' }
  const receipt = await checkInheritance(pin, sub, produced, reader)
  return { governed: true, pin, receipt, refusal: receipt.admissible ? null : refusalText(receipt) }
}
