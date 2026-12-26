import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkInheritance, compileInheritance, refusalText, type InheritanceReader, type Pin, type Submission } from '../inheritance-gate'
import { checkContractShape, ENTITY_KINDS, RULE_KINDS } from '../design-contract-schema'
import { profilesFor } from '../inheritance-requirements'

// The two pilot contracts as the Python models dump them, and a receipt signed by scripts/box/conformance.py's own
// sign() with the test key below (so these tests also prove the box and the gate sign the same bytes).
const DIR = join(__dirname, 'fixtures', 'contracts')
const json = (f: string) => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const HEAD = json('head-contract-001.json')
const HOMESTEAD = json('mountain-passage-homestead-001.json')
const RECEIPT = readFileSync(join(DIR, 'head-contract-001.receipt.json'), 'utf8')
const KEY = 'test-box-receipt-key-0123456789abcdef'
// The receipt was captured at 1766080000; the gate checks it two days later.
const NOW = new Date((1766080000 + 2 * 24 * 3600) * 1000)

function reader(key: string | undefined = KEY): InheritanceReader {
  return {
    record: async (id) => (id === 'pydantic-design-contracts-wake-001' || id.startsWith('global-user-ui-bible') ? { body: `body of ${id}` } : null),
    liveSha: async () => null,
    assetPath: async () => null,
    picture: async () => false,
    conformanceKey: () => key,
  }
}

async function pinFor(kind: string, r = reader()): Promise<Pin> {
  const c = await compileInheritance({ artifactType: kind }, r)
  if (!c.ok || !c.pin) throw new Error(`no pin for ${kind}`)
  return c.pin
}

const sent = (pin: Pin, contracts: Submission['contracts']): Submission =>
  ({ receiver: 'claude', manifestDigest: pin.manifestDigest, sources: pin.manifest.map((e) => ({ ref: e.ref, digest: e.digest })), contracts })

describe('design contract shape, read from the generated JSON Schema', () => {
  it('reads the enums and rule kinds from the schema file', () => {
    expect(ENTITY_KINDS).toEqual(['character', 'environment', 'ui-surface', 'object'])
    expect(RULE_KINDS).toEqual(expect.arrayContaining(['palette', 'silhouette', 'budget', 'rig']))
  })

  it('accepts both pilots and refuses a contract that is not the model\'s shape', () => {
    expect(checkContractShape(HEAD)).toMatchObject({ ok: true, contractId: 'head-contract-001', entityKind: 'character' })
    expect(checkContractShape(HOMESTEAD)).toMatchObject({ ok: true, entityKind: 'environment' })
    const bad = checkContractShape({ ...HEAD, entity_kind: 'creature', mood: 'warm', rules: [{ kind: 'vibe' }] })
    expect(bad.ok).toBe(false)
    expect(bad.ok ? [] : bad.errors.join('\n')).toMatch(/unknown field mood[\s\S]*entity_kind creature[\s\S]*rule 0 has kind vibe/)
  })
})

describe('inheritance gate: character, environment and ui-surface profiles', () => {
  it('each kind is governed and pins the contracts wake-up record', async () => {
    for (const kind of ['character', 'environment', 'ui-surface']) {
      expect(profilesFor({ artifactType: kind }).map((p) => p.id)).toEqual([`${kind}-contract-v1`])
      const pin = await pinFor(kind)
      const ui = kind === 'ui-surface'
      expect(pin.requirements).toEqual([`${kind}-design-contract`, ...(ui ? ['ui-bible'] : [])])
      expect(pin.manifest.map((e) => e.ref)).toEqual(expect.arrayContaining(['records/pydantic-design-contracts-wake-001',
        ...(ui ? ['records/global-user-ui-bible-v0-1', 'records/global-user-ui-bible-sheet-003-author-harvest-001'] : [])]))
    }
  })

  it('PASS character: the head contract with a box-signed receipt is admissible, awaiting the author', async () => {
    const pin = await pinFor('character')
    const r = await checkInheritance(pin, sent(pin, [{ requirement: 'character-design-contract', contract: HEAD, receipt: RECEIPT }]), [], reader(), NOW)
    expect(r.missing).toEqual([])
    expect(r.tiers.conformance).toEqual([{ requirement: 'character-design-contract', contractId: 'head-contract-001', status: 'conformant' }])
    expect(r.tiers.qualification.status).toBe('admissible-awaiting-author')
    expect(r.tiers.qualification.authorJudges.map((j) => j.requirement)).toEqual(['character-design-contract'])
  })

  it('REFUSE character: no contract, a tampered receipt, no key, and a failing measurement', async () => {
    const pin = await pinFor('character')
    const status = async (contracts: Submission['contracts'], key?: string) =>
      (await checkInheritance(pin, sent(pin, contracts), [], reader(key), NOW)).tiers.conformance[0].status
    expect(await status([])).toBe('absent')
    expect(await status([{ requirement: 'character-design-contract', contract: HEAD }])).toBe('receipt-absent')
    const tampered = RECEIPT.replace('3120 <= 4000', '9999 <= 4000')
    expect(await status([{ requirement: 'character-design-contract', contract: HEAD, receipt: tampered }])).toBe('receipt-refused')
    expect(await status([{ requirement: 'character-design-contract', contract: HEAD, receipt: RECEIPT }], '')).toBe('receipt-refused')
    const r = await checkInheritance(pin, sent(pin, [{ requirement: 'character-design-contract', contract: HEAD, receipt: tampered }]), [], reader(), NOW)
    expect(r.admissible).toBe(false)
    expect(refusalText(r)).toMatch(/\[conformance\] character-design-contract: receipt-refused: .*signature does not match/)
  })

  it('REFUSE character: a receipt for another contract, or a contract of another kind', async () => {
    const pin = await pinFor('character')
    const other = { ...HEAD, contract_id: 'head-contract-002' }
    const a = await checkInheritance(pin, sent(pin, [{ requirement: 'character-design-contract', contract: other, receipt: RECEIPT }]), [], reader(), NOW)
    expect(a.tiers.conformance[0].status).toBe('contract-mismatch')
    const b = await checkInheritance(pin, sent(pin, [{ requirement: 'character-design-contract', contract: HOMESTEAD, receipt: RECEIPT }]), [], reader(), NOW)
    expect(b.tiers.conformance[0].status).toBe('wrong-entity')
  })

  it('REFUSE environment: the homestead contract without a receipt; and a stale receipt is refused', async () => {
    const pin = await pinFor('environment')
    const a = await checkInheritance(pin, sent(pin, [{ requirement: 'environment-design-contract', contract: HOMESTEAD }]), [], reader(), NOW)
    expect(a.tiers.conformance).toEqual([{ requirement: 'environment-design-contract', contractId: 'mountain-passage-homestead-001', status: 'receipt-absent' }])
    const late = new Date((1766080000 + 9 * 24 * 3600) * 1000)
    const b = await checkInheritance(pin, sent(pin, [{ requirement: 'environment-design-contract', contract: HOMESTEAD, receipt: RECEIPT }]), [], reader(), late)
    expect(b.tiers.conformance[0].status).toBe('receipt-refused')
  })

  it('PASS environment: a box receipt for the homestead contract clears it', async () => {
    // Re-sign the same body for the homestead with the TypeScript mirror of the box's canon(): the gate cannot tell them apart.
    const { createHmac } = await import('node:crypto')
    const body = { ...JSON.parse(RECEIPT), contractId: 'mountain-passage-homestead-001' }
    delete body.mac
    const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
      : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)
    const receipt = JSON.stringify({ ...body, mac: createHmac('sha256', Buffer.from(KEY)).update(canon(body)).digest('hex') })
    const pin = await pinFor('environment')
    const r = await checkInheritance(pin, sent(pin, [{ requirement: 'environment-design-contract', contract: HOMESTEAD, receipt }]), [], reader(), NOW)
    expect(r.admissible).toBe(true)
  })

  it('BOX RUN: a real conformance.py run of head contract 001 on sect-woman-b is verified, and refused on its findings', async () => {
    // scripts/box/conformance.py run() on public/foundry/characters/sect-woman-b.glb, signed with the test key. The
    // signature verifies, so the refusal is the box's measurements, not a forgery: the pilot cannot pass yet (see
    // the tickets filed from cmxtbp2oo08o5kv9ny5zvyxpm).
    const run = readFileSync(join(DIR, 'head-contract-001.sect-woman-b.box-run.json'), 'utf8')
    expect(JSON.parse(run).glbSha256).toBe('e1874435f9cca6d564584ffc24ff8b775cb3d2df16dbd98a4893adb906a179c1')
    const pin = await pinFor('character')
    const r = await checkInheritance(pin, sent(pin, [{ requirement: 'character-design-contract', contract: HEAD, receipt: run }]), [], reader(), NOW)
    expect(r.tiers.conformance[0].status).toBe('receipt-refused')
    const reason = r.missing[0].reason
    expect(reason).not.toMatch(/signature/)
    expect(reason).toMatch(/rig:seat fail/)
    expect(reason).toMatch(/dimension:seat unmeasured.*silhouette:neck unmeasured/)
  })

  it('SHADOW: the same refusal is logged, not enforced, and the rest of the gate still holds', async () => {
    const pin = await pinFor('character')
    const r = await checkInheritance(pin, sent(pin, []), [], { ...reader(), conformanceMode: () => 'shadow' }, NOW)
    expect(r.admissible).toBe(true)
    expect(r.shadow?.map((m) => `${m.tier}:${m.requirement}:${m.reason}`)).toEqual(['conformance:character-design-contract:absent'])
    const unread = await checkInheritance(pin, { ...sent(pin, []), sources: [] }, [], { ...reader(), conformanceMode: () => 'shadow' }, NOW)
    expect(unread.admissible).toBe(false)
    expect(unread.missing[0].tier).toBe('source')
  })

  it('the encounter profile is unchanged: it has no conformance tier entries', async () => {
    expect(profilesFor({ artifactType: 'player-encounter' }).map((p) => p.id)).toEqual(['player-encounter-v1'])
  })
})
