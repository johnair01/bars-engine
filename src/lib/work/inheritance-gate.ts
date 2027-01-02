/**
 * The inheritance gate: manufacturing cannot finish, publish canonically or ask for author qualification until the
 * knowledge its profile requires is pinned, bound into the artifact and shown running. Reading, citing or claiming a
 * record satisfies nothing here.
 *
 * It answers five tiers and keeps them apart (ticket cmxoz42xi05hckv9ntog7uni6; conformance, cmxt8xoj508i5kv9ny9pmh785):
 *   source         the receiver retrieved each pinned record and its digest equals the pin, the pin equals the store now
 *                  (else stale), the record exists (else missing), the receiver is in the entry's scope (else
 *                  unauthorized), and the receiver's manifest digest equals the pin's (else mismatched);
 *   binding        the produced files actually load or carry the inherited component, and that component is served at the
 *                  sha the receiver bound (live store or asset-foundry registry);
 *   runtime        browser evidence exists in the picture store (motion needs two distinct frames);
 *   conformance    the artifact declares a design contract of the right entity kind, in the shape the generated JSON
 *                  Schema allows, and a box-signed conformance receipt for that contract clears every measured rule;
 *   qualification  never granted here. The gate says whether an author look is admissible; Wendell's answer qualifies.
 *
 * Pure: every read goes through InheritanceReader, so tests run with no database and the server passes real readers.
 */
import { createHash } from 'node:crypto'
import { UNPACKING_QUESTIONS } from '@/lib/quest-grammar/unpacking-constants'
import { manifestDigest, validateManifest, type ManifestEntry } from './manifest'
import { profileForGame, profilesFor, type Profile, type Requirement, type RuntimeKind, type Selectors } from './inheritance-requirements'
import { checkContractShape } from './design-contract-schema'
import { verifyConformance } from '@/lib/board/conformance'

export const GATE_VERSION = 'inheritance-gate-v1'
/** Who may receive pinned knowledge. A wildcard is refused by validateManifest. */
export const RECEIVERS = ['chatgpt', 'claude', 'freebuff', 'box', 'codex', 'session']

export const sha256 = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex')

export interface InheritanceReader {
  /** A store record's body, or null. */
  record(id: string): Promise<{ body: string } | null>
  /** The current sha of a live file, or null when it is not served. */
  liveSha(path: string): Promise<string | null>
  /** The served path of a registered asset revision (uaf:<id>@<sha>), '' when it has none, null when not registered. */
  assetPath(ref: string): Promise<string | null>
  /**
   * The glTF animation names in a registered asset revision's served GLB, read from its bytes (glbAnimationNames); null
   * when the revision or its bytes cannot be read. Absent, a binding that names a clip is refused as clip-unread.
   */
  assetClips?(ref: string): Promise<string[] | null>
  /** True when the picture store holds this sha. */
  picture(sha: string): Promise<boolean>
  /** The key the box signs conformance receipts with (BOX_RECEIPT_KEY). Absent, every receipt is refused. */
  conformanceKey?(): string | undefined
  /**
   * 'enforce' (the default here) counts conformance findings as missing. 'shadow' records them in the receipt's
   * `shadow` list and refuses nothing, so the tier can run for a week before it gates (ticket cmxt8xpb108i7kv9njq7vub8f).
   */
  conformanceMode?(): 'shadow' | 'enforce'
}

export type Pin = {
  version: string
  profiles: string[]
  selectors: Selectors
  requirements: string[]
  manifest: ManifestEntry[]
  manifestDigest: string
  compiledAt: string
}

export type Missing = { requirement: string; tier: 'source' | 'binding' | 'runtime' | 'produced' | 'conformance'; reason: string; fix: string }

export type Submission = {
  receiver?: string
  manifestDigest?: string
  /** What the receiver retrieved: each pinned ref with the sha256 of the bytes it read. */
  sources?: { ref: string; digest: string }[]
  /** Each requirement's executable binding: a live path or a uaf ref, and the sha the receiver loaded. */
  bindings?: { requirement: string; target: string; sha?: string }[]
  runtime?: { requirement: string; kind: RuntimeKind; pictures: string[]; url?: string }[]
  artDirection?: string
  /** Each conformance requirement's design contract (the Pydantic model's JSON) and the box's signed conformance.json text. */
  contracts?: { requirement: string; contract: unknown; receipt?: string }[]
}

export type Receipt = {
  version: string
  ok: boolean
  admissible: boolean
  checkedAt: string
  receiver: string | null
  pinDigest: string
  tiers: {
    source: { ref: string; status: string }[]
    binding: { requirement: string; target: string | null; status: string }[]
    runtime: { requirement: string; kind: string; status: string; pictures: number }[]
    conformance: { requirement: string; contractId: string | null; status: string }[]
    qualification: { status: 'not-admissible' | 'admissible-awaiting-author'; authorJudges: { requirement: string; judge: string }[] }
  }
  produced: { path: string; sha: string }[]
  missing: Missing[]
  /** Conformance findings logged in shadow mode: what enforcement would refuse. */
  shadow?: Missing[]
}

function requirementsOf(profiles: Profile[]): Requirement[] {
  const seen = new Map<string, Requirement>()
  for (const p of profiles) for (const r of p.requirements) if (!seen.has(r.id)) seen.set(r.id, r)
  return [...seen.values()]
}

/** Requirements for a pin, by id, from the compiled registry. An id the registry no longer holds is a stale pin. */
function pinnedRequirements(pin: Pin): { reqs: Requirement[]; unknown: string[] } {
  const all = requirementsOf(profilesFor(pin.selectors))
  const reqs = pin.requirements.map((id) => all.find((r) => r.id === id)).filter((r): r is Requirement => !!r)
  return { reqs, unknown: pin.requirements.filter((id) => !all.some((r) => r.id === id)) }
}

/**
 * Resolve what a piece of work must inherit from its campaign, goal, quest, move and artifact type, and pin every source
 * at its current body digest. A source the store does not hold refuses the pin: knowledge that cannot be read cannot be
 * required silently.
 */
export async function compileInheritance(sel: Selectors, reader: InheritanceReader, scope: string[] = RECEIVERS, now = new Date()):
  Promise<{ ok: true; pin: Pin } | { ok: false; error: string } | { ok: true; pin: null }> {
  const profiles = profilesFor(sel)
  if (!profiles.length) return { ok: true, pin: null }
  const reqs = requirementsOf(profiles)
  const refs = [...new Set(reqs.flatMap((r) => r.sources))]
  const entries: ManifestEntry[] = []
  for (const ref of refs) {
    const got = await reader.record(ref.slice('records/'.length))
    if (!got) return { ok: false, error: `inheritance source missing from the store: ${ref}` }
    entries.push({ ref, digest: sha256(got.body), profile: 'body-utf8-v1', maxBytes: 1_048_576, required: true, scope: [...scope] })
  }
  const v = validateManifest(entries)
  if (!v.ok) return { ok: false, error: v.error }
  return { ok: true, pin: {
    version: GATE_VERSION, profiles: profiles.map((p) => p.id), selectors: { ...sel }, requirements: reqs.map((r) => r.id),
    manifest: v.manifest, manifestDigest: v.digest, compiledAt: now.toISOString(),
  } }
}

/** Compile a pin for a live game's canonical publication, from the profile that governs the game. */
export async function compileForGame(game: string, reader: InheritanceReader, now = new Date()) {
  const p = profileForGame(game)
  if (!p) return { ok: true as const, pin: null }
  return compileInheritance({ artifactType: p.match.artifactType?.[0] }, reader, RECEIVERS, now)
}

/** The animation names in a GLB's JSON chunk, or null when the bytes are not a binary glTF. */
export function glbAnimationNames(bytes: Uint8Array): string[] | null {
  if (bytes.length < 20) return null
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (v.getUint32(0, true) !== 0x46546c67 || v.getUint32(16, true) !== 0x4e4f534a) return null
  const len = v.getUint32(12, true)
  if (20 + len > bytes.length) return null
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as { animations?: { name?: unknown }[] }
    return (json.animations ?? []).map((a, i) => (typeof a.name === 'string' ? a.name : `animation_${i}`))
  } catch { return null }
}

const unpackingLabels = (): string[] => UNPACKING_QUESTIONS.map((q) => q.label)

function servedPath(target: string): string {
  return target.startsWith('live/') ? target.slice('live/'.length) : target
}

/** True when some produced text loads the component: its served path, its file name under that game, or its uaf ref. */
function loads(texts: string[], needles: string[]): boolean {
  return needles.some((n) => n && texts.some((t) => t.includes(n)))
}

/**
 * Check a submission against a pin. `produced` holds the artifact's files as they are or are about to be served; the gate
 * reads their bytes itself and never takes the receiver's word for what they contain.
 */
export async function checkInheritance(pin: Pin, sub: Submission, produced: { path: string; text: string }[],
  reader: InheritanceReader, now = new Date()): Promise<Receipt> {
  const missing: Missing[] = []
  if (produced.some(f => isCandidatePath(f.path)))
    missing.push({ requirement: 'publication', tier: 'produced', reason: 'candidate page is exploratory',
      fix: 'Submit the canonical path for qualification. Candidate publication remains available for practice.' })
  const receiver = typeof sub.receiver === 'string' ? sub.receiver : null
  const { reqs, unknown } = pinnedRequirements(pin)
  const reqOfRef = (ref: string) => reqs.find((r) => r.sources.includes(ref))?.id ?? 'source'
  for (const id of unknown) missing.push({ requirement: id, tier: 'source', reason: 'stale-pin: the registry no longer holds this requirement', fix: 'Recompile the pin.' })

  // Source tier.
  const source: Receipt['tiers']['source'] = []
  if (manifestDigest(pin.manifest) !== pin.manifestDigest)
    missing.push({ requirement: 'pin', tier: 'source', reason: 'pin-tampered: the manifest does not hash to its digest', fix: 'Recompile the pin.' })
  if (sub.manifestDigest !== pin.manifestDigest)
    missing.push({ requirement: 'pin', tier: 'source', reason: `mismatched-manifest: the receiver inherited ${sub.manifestDigest ?? 'nothing'}, the pin is ${pin.manifestDigest}`, fix: 'Read the pinned manifest (chatgpt_context or inheritance_check) and retrieve every entry.' })
  const claimed = new Map((sub.sources ?? []).map((s) => [s.ref, s.digest]))
  for (const e of pin.manifest) {
    const req = reqOfRef(e.ref)
    let status = 'retrieved'
    const cur = await reader.record(e.ref.slice('records/'.length))
    if (!receiver || !e.scope.includes(receiver)) status = 'unauthorized'
    else if (!cur) status = 'missing'
    else if (sha256(cur.body) !== e.digest) status = 'stale'
    else if (!claimed.has(e.ref)) status = 'not-retrieved'
    else if (claimed.get(e.ref) !== e.digest) status = 'mismatched'
    source.push({ ref: e.ref, status })
    if (status !== 'retrieved') missing.push({ requirement: req, tier: 'source', reason: `${status}: ${e.ref}`,
      fix: status === 'stale' ? 'The source changed after the pin: recompile the pin and read it again.'
        : status === 'unauthorized' ? `Only ${e.scope.join(', ')} may receive this pin.`
        : `Read ${e.ref} and send the sha256 of its body (${e.digest.slice(0, 12)}…).` })
  }

  // Binding tier.
  const texts = produced.map((f) => f.text)
  const binding: Receipt['tiers']['binding'] = []
  for (const r of reqs) {
    if (!r.bind) continue
    if (r.bind.kind === 'canonical-unpacking') {
      const absent = unpackingLabels().filter((l) => !texts.some((t) => t.includes(l) || t.includes(l.replace(/'/g, "\\'"))))
      const status = absent.length ? 'reinvented' : 'bound'
      binding.push({ requirement: r.id, target: 'UNPACKING_QUESTIONS', status })
      if (absent.length) missing.push({ requirement: r.id, tier: 'binding', reason: `reinvented: ${absent.length} of 6 canonical unpacking questions are not in the published files (first absent: "${absent[0]}")`, fix: r.fix })
      continue
    }
    const anyOf = r.bind.anyOf
    const b = (sub.bindings ?? []).find((x) => x.requirement === r.id)
    let status = 'bound'
    if (!b) status = 'unbound'
    else if (!anyOf.some((p) => b.target.startsWith(p))) status = 'unauthorized-target'
    else if (b.target.startsWith('live/')) {
      const cur = await reader.liveSha(servedPath(b.target))
      if (cur === null) status = 'missing'
      else if (cur !== b.sha) status = 'stale'
      else if (!loads(texts, [servedPath(b.target)])) status = 'cited-not-bound'
    } else {
      const m = /^uaf:([a-z0-9][a-z0-9._-]*)@([0-9a-f]{64})$/.exec(b.target)
      const path = m ? await reader.assetPath(b.target) : null
      if (!m) status = 'unpinned'
      else if (path === null) status = 'missing'
      else if (!loads(texts, [b.target, path, path.replace(/^\/live\//, '')])) status = 'cited-not-bound'
      else if (r.bind.clip) {
        const want = r.bind.clip.toLowerCase()
        const clips = reader.assetClips ? await reader.assetClips(b.target) : null
        if (clips === null) status = 'clip-unread'
        else if (!clips.some((c) => c.toLowerCase().includes(want))) status = `no-${want}-clip`
      }
    }
    binding.push({ requirement: r.id, target: b?.target ?? null, status })
    if (status !== 'bound') missing.push({ requirement: r.id, tier: 'binding', reason: `${status}${b ? ': ' + b.target : ''}`,
      fix: status === 'cited-not-bound' ? `The component exists but the published files never load it. ${r.fix}` : r.fix })
  }

  // Produced prerequisite: the art direction record.
  for (const r of reqs) {
    if (r.produced === 'exhibit-game') {
      const spec = produced.find((f) => f.path.endsWith('/exhibit-game.json'))
      let game: Record<string, unknown> | null = null
      try { game = spec ? JSON.parse(spec.text) as Record<string, unknown> : null } catch { /* malformed is refused below */ }
      const states = Array.isArray(game?.states) ? game.states : []
      const moves = Array.isArray(game?.transitions) ? game.transitions : []
      const ids = new Set(states.filter((s): s is string => typeof s === 'string' && !!s.trim()))
      const transitions = moves.length > 0 && moves.every((m) => m && typeof m === 'object'
        && ids.has(m.from) && ids.has(m.to) && typeof m.action === 'string' && !!m.action.trim()
        && typeof m.object === 'string' && !!m.object.trim()
        && typeof m.visibleConsequence === 'string' && !!m.visibleConsequence.trim())
      const engine = typeof game?.stateEngine === 'string' ? game.stateEngine : ''
      const loaded = !!engine && produced.some((f) => f.path !== spec?.path && f.text.includes(engine))
      const valid = ids.size >= 3 && transitions && loaded
        && typeof game?.invitation === 'string' && !!game.invitation.trim()
        && typeof game?.joyHypothesis === 'string' && !!game.joyHypothesis.trim()
        && typeof game?.recovery === 'string' && !!game.recovery.trim()
        && typeof game?.persistence === 'string' && !!game.persistence.trim()
        && typeof game?.completion === 'string' && !!game.completion.trim()
        && typeof game?.gameDesignerReview === 'string' && !!game.gameDesignerReview.trim()
        && typeof game?.artDirectionRevision === 'string' && !!game.artDirectionRevision.trim()
        && typeof game?.conceptPOV === 'string' && !!game.conceptPOV.trim()
      if (!valid) missing.push({ requirement: r.id, tier: 'produced', reason: 'missing or invalid exhibit-game.json with a loaded engine, states, observable legal transitions and continuity', fix: r.fix })
    }
    if (r.id === 'ui-bible' && pin.profiles.includes('commons-exhibit-game-v1')) {
      const surfaces = produced.filter((f) => /\.(?:html|css|js|mjs)$/.test(f.path) && /<(?:button|input|select|textarea)\b|createElement\(['"](?:button|input|select|textarea)['"]\)|\.onclick\s*=/.test(f.text))
      for (const surface of surfaces) if (!/@ui-bible\s+[\w-]+/.test(surface.text) || !/(?:ub-|--ui-|card-tokens)/.test(surface.text))
        missing.push({ requirement: r.id, tier: 'produced', reason: `${surface.path} has controls without a UI Bible citation and shared visual piece`, fix: r.fix })
    }
    if (r.produced !== 'art-direction') continue
    const id = (sub.artDirection ?? '').trim()
    const doc = id ? await reader.record(id) : null
    const reason = !id ? 'absent' : !doc ? 'missing' : !/aesthetic-contract/.test(doc.body) ? 'no-aesthetic-contract'
      : !/(https?:\/\/|\b[0-9a-f]{64}\b|records\/)/.test(doc.body) ? 'no-visual-precedent' : null
    if (reason) missing.push({ requirement: r.id, tier: 'produced', reason: `art-direction ${reason}${id ? ': ' + id : ''}`, fix: r.fix })
  }

  // Runtime tier.
  const runtime: Receipt['tiers']['runtime'] = []
  for (const r of reqs) for (const kind of r.runtime ?? []) {
    const ev = (sub.runtime ?? []).find((x) => x.requirement === r.id && x.kind === kind)
    const pics = [...new Set((ev?.pictures ?? []).filter((s) => /^[0-9a-f]{64}$/.test(s)))]
    let held = 0
    for (const s of pics) if (await reader.picture(s)) held++
    const need = kind === 'motion-frames' ? 2 : 1
    const status = !ev ? 'absent' : held < pics.length ? 'picture-missing' : held < need ? (kind === 'motion-frames' ? 'static' : 'absent') : 'observed'
    runtime.push({ requirement: r.id, kind, status, pictures: held })
    if (status !== 'observed') missing.push({ requirement: r.id, tier: 'runtime', reason: `${kind} ${status}`,
      fix: kind === 'motion-frames' ? 'Store two browser frames of the figure taken at different times; identical frames are a T-pose.' : r.fix })
  }

  // Conformance tier: a declared design contract of the right kind, and a box receipt that clears it.
  const conformance: Receipt['tiers']['conformance'] = []
  const shadowMode = reader.conformanceMode?.() === 'shadow'
  const shadow: Missing[] = []
  for (const r of reqs) {
    if (!r.conformance) continue
    const c = (sub.contracts ?? []).find((x) => x.requirement === r.id)
    const shape = c ? checkContractShape(c.contract) : null
    let status = 'conformant'
    let detail = ''
    if (!c) status = 'absent'
    else if (!shape!.ok) { status = 'contract-invalid'; detail = shape!.errors.join('; ') }
    else if (shape!.entityKind !== r.conformance.entityKind) { status = 'wrong-entity'; detail = `declared ${shape!.entityKind}, needs ${r.conformance.entityKind}` }
    else if (!c.receipt) status = 'receipt-absent'
    else {
      const v = verifyConformance(c.receipt, reader.conformanceKey?.(), undefined, now.getTime() / 1000)
      let receiptContract: unknown = null
      try { receiptContract = (JSON.parse(c.receipt) as { contractId?: unknown }).contractId } catch { /* verifyConformance reported it */ }
      if (!v.ok) { status = 'receipt-refused'; detail = v.reasons.join('; ') }
      else if (receiptContract !== shape!.contractId) { status = 'contract-mismatch'; detail = `the receipt measured ${String(receiptContract)}, the artifact declares ${shape!.contractId}` }
    }
    conformance.push({ requirement: r.id, contractId: shape && shape.ok ? shape.contractId : null, status })
    if (status !== 'conformant')
      (shadowMode ? shadow : missing).push({ requirement: r.id, tier: 'conformance', reason: detail ? `${status}: ${detail}` : status, fix: r.fix })
  }

  const admissible = missing.length === 0
  return {
    version: GATE_VERSION, ok: admissible, admissible, checkedAt: now.toISOString(), receiver, pinDigest: pin.manifestDigest,
    tiers: { source, binding, runtime, conformance, qualification: {
      status: admissible ? 'admissible-awaiting-author' : 'not-admissible',
      authorJudges: reqs.filter((r) => r.authorJudges).map((r) => ({ requirement: r.id, judge: r.authorJudges! })),
    } },
    produced: produced.map((f) => ({ path: f.path, sha: sha256(f.text) })),
    missing,
    ...(shadow.length ? { shadow } : {}),
  }
}

/** One line per missing prerequisite, for a refusal a receiving agent can act on. */
export function refusalText(r: Receipt): string {
  return `inheritance-missing: ${r.missing.length} prerequisite(s) unmet, so this cannot finish, publish canonically or be qualified.\n`
    + r.missing.map((m) => `- [${m.tier}] ${m.requirement}: ${m.reason}. Do: ${m.fix}`).join('\n')
}

export const RECEIPT_FILE = 'inheritance-receipt.json'
/** Paths under a governed game that are exploratory: publishable without the gate, never qualifiable or canonical. */
export const isCandidatePath = (path: string) => /^[^/]+\/candidate\//.test(path)
export const gameOf = (path: string) => path.split('/')[0]
