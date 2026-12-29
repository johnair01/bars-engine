import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canonicalJson, decideQualification, obligationKey, QUALIFICATION_RECIPES, readQualification, receiptKey, settleQualification } from '../../../../scripts/box/capability-routing.mjs'
import { NEEDS_LOCAL_PG, needsLocalPg, obligationOf } from '../concept-art'
import { PROBE_TTL_MS, probeFault, qualificationFit, qualificationGrants } from '../queue-shared'

const FILE = 'src/lib/work/__tests__/fixtures/qualification/parity-vectors.json'
const raw = readFileSync(FILE)
const V = JSON.parse(raw.toString()) as Record<string, any>
const RECIPE = (QUALIFICATION_RECIPES as Record<string, any>)['postgres/local-build@1']

describe('the qualification contract answers as its Pydantic reference does', () => {
  it('reads the exact vectors the Grow Up stored', () => {
    expect(createHash('sha256').update(raw).digest('hex')).toBe('cfc5bc18fd4e4d5176e414ad3fc3789488b682ba511e5947109e21b6263e6bad')
    expect([V.route_vectors.length, V.return_vectors.length]).toEqual([16, 11])
  })
  it.each<[string, any]>(V.route_vectors.map((x: any): [string, any] => [x.name, x]))('route: %s', (_n, x) => {
    expect(decideQualification(x.obligation, x.snapshot, x.now)).toEqual(x.expected)
  })
  it.each<[string, any]>(V.return_vectors.map((x: any): [string, any] => [x.name, x]))('return: %s', (_n, x) => {
    expect(settleQualification({ ...x, route: x.snapshot.routes.find((r: any) => r.route_id === x.route_id), at: x.now })).toEqual(x.expected)
  })
  it('keys the same content the same, whatever the order or spelling of a UTC time', () => {
    const { receipt, obligation } = V.return_vectors[0]
    expect(receiptKey({ ...receipt, ended_at: '2026-12-28T21:13:50.000+00:00' })).toBe(receiptKey(receipt))
    expect(obligationKey(Object.fromEntries(Object.entries(obligation).reverse()))).toBe(obligationKey(obligation))
    expect(canonicalJson({ b: 'é😀\u007f', a: null })).toBe('{"a":null,"b":"\\u00e9\\ud83d\\ude00\\u007f"}')
  })
  it('refuses a command, a wrong shape and a hosted read dressed as a local one', () => {
    const o = V.return_vectors[0].obligation
    for (const bad of [{ command: 'arbitrary shell' }, { checks: [] }, { checks: [...o.checks, ...o.checks] }, { phase: 'integration_tree' },
      { phase: 'hosted_readback' }, { isolation: 'readonly_hosted' }, { target: { ...o.target, revision: 'main' } }, { target: { ...o.target, schema_baseline: null } }])
      expect(() => readQualification('Obligation', { ...o, ...bad }), JSON.stringify(bad)).toThrow()
  })
})

describe('proof and permission are read apart', () => {
  const o = { ...V.return_vectors[0].obligation, recipe: 'postgres/local-build@1', recipe_digest: RECIPE.digest }
  const probe = { recipe: o.recipe, recipe_digest: RECIPE.digest, isolation: 'disposable_db', environment: 'runner-1', db: { host: '127.0.0.1', name: 'bars_x' },
    revision: 'a'.repeat(40), tree: 'b'.repeat(40), commands: RECIPE.commands.map((command: string) => ({ command, exit: 0 })) }
  it('grants nobody until the steward names a lane, and reads a malformed list as nothing', () => {
    expect(qualificationGrants({}).size).toBe(0)
    expect(qualificationGrants({ QUALIFICATION_GRANTS: 'claude, claude=postgres, =x@1, claude=postgres/local-build@0' }).size).toBe(0)
    expect([...qualificationGrants({ QUALIFICATION_GRANTS: 'claude=postgres/local-build@1, freebuff=postgres/local-build@1+private' })])
      .toEqual([['claude=postgres/local-build@1', { private: false }], ['freebuff=postgres/local-build@1', { private: true }]])
  })
  it('takes a probe only from a local disposable database with every command at exit 0', () => {
    expect(probeFault(probe, o, RECIPE)).toBeNull()
    for (const host of ['db.prisma.io', 'ep-x.neon.tech', '10.0.0.5', '127.0.0.1.example.com', '']) expect(probeFault({ ...probe, db: { host, name: 'x' } }, o, RECIPE), host).toBe('probe-not-on-a-disposable-local-database')
    expect(probeFault({ ...probe, commands: probe.commands.slice(0, 1) }, o, RECIPE)).toBe('probe-did-not-pass')
    expect(probeFault({ ...probe, commands: probe.commands.map((c: any) => ({ ...c, exit: 1 })) }, o, RECIPE)).toBe('probe-did-not-pass')
    expect(probeFault({ ...probe, recipe_digest: 'c'.repeat(64) }, o, RECIPE)).toBe('probe-of-another-recipe')
    expect(probeFault({ ...probe, revision: 'main' }, o, RECIPE)).toBe('probe-names-no-exact-build')
    expect(PROBE_TTL_MS).toBe(6 * 60 * 60 * 1000)
  })
  it('leaves every other ticket alone, and reads an obligation from a brief', async () => {
    const block = '```qualification\n' + JSON.stringify(o) + '\n```\n'
    expect(needsLocalPg({ rows: [] }, 'Run scripts/local/check.sh --build on PostgreSQL')).toBe(false)
    expect(await qualificationFit({} as never, { basis: { needs: ['image'] }, brief: 'postgres' })).toBeNull()
    expect(needsLocalPg({ needs: [NEEDS_LOCAL_PG] })).toBe(true)
    expect(obligationOf({}, `Qualify this.\n\n${block}`)).toEqual(o)
    expect(await qualificationFit({} as never, { basis: { needs: [NEEDS_LOCAL_PG] }, brief: 'no obligation' })).toMatchObject({ lane: null, offers: [], reason: expect.stringMatching(/^needs-local-postgres-build: .*no readable/) })
    expect(await qualificationFit({} as never, { basis: {}, brief: '```qualification\nnot json\n```' })).toMatchObject({ lane: null })
  })
})


describe('offline browser transport is a scoped probe, not live gameplay', () => {
  const recipe = (QUALIFICATION_RECIPES as Record<string, any>)['browser/verify-qualifying@1']
  const target = {kind:'git',repo:'johnair01/bars-engine',revision:'a'.repeat(40),tree:'b'.repeat(40)}
  const o = { ...V.return_vectors[0].obligation, recipe:'browser/verify-qualifying@1',
    recipe_digest:recipe.digest, operation:recipe.operation, isolation:recipe.isolation, phase:'integration_tree',target }
  const probe = {recipe:o.recipe,recipe_digest:recipe.digest,isolation:'no_db',environment:'box-browser',revision:target.revision,tree:target.tree,
    commands:recipe.commands.map((command:string)=>({command,exit:0})),browser:{transport:'ready',network:'none',webgl:true,rendered:true,witness_ref:'foundry:file',witness_sha256:'c'.repeat(64)}}
  it('accepts the exact witnessed offline browser operation without a fake local PG',()=>expect(probeFault(probe,o,recipe)).toBeNull())
  it('never treats a transport timeout as game-play evidence',()=>expect(probeFault({...probe,browser:{...probe.browser,transport:'timeout'}},o,recipe)).toBe('browser-transport-timeout'))
  it('rejects another exact revision, missing render and live scope',()=>{
    expect(probeFault({...probe,revision:'d'.repeat(40)},o,recipe)).toBe('browser-probe-target-mismatch')
    expect(probeFault({...probe,browser:{...probe.browser,rendered:false}},o,recipe)).toBe('browser-render-witness-missing')
    expect(probeFault(probe,{...o,phase:'hosted_readback'},recipe)).toBe('browser-probe-wrong-scope')
  })
})
