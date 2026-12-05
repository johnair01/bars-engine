import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { FOUNDRY_TOOLS } from '../foundry-tools'

const DIR = path.join(process.cwd(), 'tools/foundry/instruments')
const fixture: Record<string, Record<string, unknown>> = JSON.parse(readFileSync(path.join(DIR, 'fixtures/greybox-minimal-inputs.json'), 'utf8'))

type Schema = { type?: string; properties?: Record<string, Schema>; required?: string[]; items?: Schema; enum?: unknown[]; oneOf?: Schema[]; additionalProperties?: boolean | Schema }

/** Small JSON-Schema subset checker: type, required, enum, properties, items, oneOf, additionalProperties. Returns error paths. */
function check(schema: Schema, v: unknown, at = '$'): string[] {
  if (schema.oneOf) return schema.oneOf.some((s) => check(s, v, at).length === 0) ? [] : [`${at}: matches none of oneOf`]
  const t = schema.type
  if (t === 'string' && typeof v !== 'string') return [`${at}: not a string`]
  if (t === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return [`${at}: not a number`]
  if (t === 'boolean' && typeof v !== 'boolean') return [`${at}: not a boolean`]
  if (schema.enum && !schema.enum.includes(v)) return [`${at}: not one of ${schema.enum.join('|')}`]
  const errs: string[] = []
  if (t === 'array') {
    if (!Array.isArray(v)) return [`${at}: not an array`]
    if (schema.items) v.forEach((x, i) => errs.push(...check(schema.items!, x, `${at}[${i}]`)))
  }
  if (t === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return [`${at}: not an object`]
    const o = v as Record<string, unknown>
    for (const k of schema.required ?? []) if (!(k in o)) errs.push(`${at}.${k}: required`)
    for (const [k, s] of Object.entries(schema.properties ?? {})) if (k in o) errs.push(...check(s, o[k], `${at}.${k}`))
    if (schema.additionalProperties === false) for (const k of Object.keys(o)) if (!schema.properties?.[k]) errs.push(`${at}.${k}: not allowed`)
    if (typeof schema.additionalProperties === 'object') for (const [k, x] of Object.entries(o)) if (!schema.properties?.[k]) errs.push(...check(schema.additionalProperties, x, `${at}.${k}`))
  }
  return errs
}

const schemaOf = (name: string) => FOUNDRY_TOOLS.find((t) => t.name === name)!.inputSchema as unknown as Schema

/** Remove one required key at the first level that has a required list, walking down the first required object. */
function withoutRequired(schema: Schema, v: Record<string, unknown>): { input: Record<string, unknown>; path: string }[] {
  const out: { input: Record<string, unknown>; path: string }[] = []
  const walk = (s: Schema, node: Record<string, unknown>, root: Record<string, unknown>, at: string) => {
    for (const k of s.required ?? []) {
      const copy = JSON.parse(JSON.stringify(root))
      let target = copy
      for (const part of at.split('.').filter(Boolean)) target = target[part]
      delete target[k]
      out.push({ input: copy, path: `${at}.${k}` })
      const sub = s.properties?.[k]
      if (sub?.type === 'object' && node[k] && typeof node[k] === 'object') walk(sub, node[k] as Record<string, unknown>, root, `${at}.${k}`)
    }
  }
  walk(schema, v, v, '')
  return out
}

describe('greybox tool schemas against the real instruments', () => {
  it('has a minimal fixture for every tool', () => {
    expect(Object.keys(fixture).sort()).toEqual(FOUNDRY_TOOLS.map((t) => t.name).sort())
  })

  for (const tool of FOUNDRY_TOOLS) {
    it(`${tool.name}: the minimal input satisfies the schema and the real instrument accepts it`, () => {
      expect(check(schemaOf(tool.name), fixture[tool.name])).toEqual([])
      const py = 'import json,sys;sys.path.insert(0,sys.argv[1]);import serve;f=json.load(open(sys.argv[2]));n=sys.argv[3];c,o=serve.run_limited(serve.TOOLS[n],f[n]);print(json.dumps([c,o]))'
      const out = execFileSync('python3', ['-I', '-c', py, DIR, path.join(DIR, 'fixtures/greybox-minimal-inputs.json'), tool.name], { encoding: 'utf8' })
      const [code, body] = JSON.parse(out.trim().split('\n').pop()!)
      expect(code, JSON.stringify(body)).toBe(200)
    })

    it(`${tool.name}: an input missing a required field is rejected by the schema`, () => {
      const cases = withoutRequired(schemaOf(tool.name), fixture[tool.name])
      expect(cases.length).toBeGreaterThan(0)
      for (const c of cases) expect(check(schemaOf(tool.name), c.input), c.path).not.toEqual([])
    })
  }

  it('greybox_audit: a solid without kind is rejected by the schema (the KeyError the instrument raised)', () => {
    const input = JSON.parse(JSON.stringify(fixture.greybox_audit))
    input.map.solids.push({ id: 'x' })
    expect(check(schemaOf('greybox_audit'), input)).toContain('$.map.solids[0].kind: required')
  })

  it('descriptions carry a worked example', () => {
    for (const t of FOUNDRY_TOOLS) expect(t.description).toContain('Example: {')
  })
})
