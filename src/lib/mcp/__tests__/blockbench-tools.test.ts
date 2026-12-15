import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const files = vi.hoisted(() => new Map<string, Uint8Array>())
vi.mock('@/lib/live/store', () => ({
  readLiveFile: vi.fn(async (key: string) => {
    const bytes = files.get(key)
    return bytes ? { body: new Response(bytes as unknown as BodyInit).body, entry: { sha: 'fixture', type: 'application/json', size: bytes.length, at: '' } } : null
  }),
  putLiveFile: vi.fn(async (key: string, bytes: Uint8Array) => {
    files.set(key, bytes)
    return { path: key, sha: 'registry-sha', size: bytes.length, previous: null, same: false }
  }),
  readLiveRevision: vi.fn(async () => null),
}))

import { BLOCKBENCH_TOOLS, callBlockbenchTool } from '@/lib/mcp/blockbench-tools'

function buildGlb(doc: Record<string, unknown>): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const padded = json.length + ((4 - (json.length % 4)) % 4)
  const total = 12 + 8 + padded
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, padded, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(json, 20)
  out.fill(0x20, 20 + json.length)
  return out
}

const glbDoc = (animations: { name: string }[] = [{ name: 'Idle' }, { name: 'Walk' }]) => ({
  asset: { version: '2.0', generator: 'Blockbench 5.2.4' },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [{ name: 'Body', mesh: 0 }, { name: 'Arm', translation: [4, 8, 0] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2 }] }],
  materials: [{}],
  textures: [{}],
  animations,
})

const bbmodel = (animations: { name: string }[] = [{ name: 'Idle' }, { name: 'Walk' }]) => ({
  meta: { format_version: '5.0', model_format: 'free', box_uv: false },
  name: 'Tea cup',
  resolution: { width: 64, height: 64 },
  elements: [{ name: 'cup', from: [0, 0, 0], to: [2, 4, 2], uv_offset: [0, 0], faces: { north: { uv: [0, 0, 2, 4], texture: 0 } } }],
  outliner: [{ name: 'Arm', origin: [4, 8, 0], rotation: [0, 0, 0], children: ['cup-uuid'] }],
  textures: [{ name: 'tea.png', width: 64, height: 64 }],
  animations,
})

function load(bb = bbmodel(), glb = glbDoc()) {
  files.set('blockbench/tea.bbmodel', new TextEncoder().encode(JSON.stringify(bb)))
  files.set('blockbench/tea.glb', buildGlb(glb))
}

const STAMP = 'mcp:council-token by tester~sig'
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await callBlockbenchTool(name, args, STAMP)
  if (!r) throw new Error('tool returned null')
  return r
}
const parse = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text)

beforeEach(() => {
  files.clear()
  load()
})

describe('Blockbench MCP tools', () => {
  it('declares the check as read-only and the register tool as writing', () => {
    expect(BLOCKBENCH_TOOLS.map((t) => t.name)).toEqual(['blockbench_check', 'blockbench_register'])
    expect(BLOCKBENCH_TOOLS.find((t) => t.name === 'blockbench_check')?.annotations.readOnlyHint).toBe(true)
    expect(BLOCKBENCH_TOOLS.find((t) => t.name === 'blockbench_register')?.annotations.readOnlyHint).toBe(false)
    expect(BLOCKBENCH_TOOLS.every((t) => t.inputSchema.type === 'object')).toBe(true)
  })

  it('checks a live .bbmodel and .glb pair and returns the findings', async () => {
    const res = await call('blockbench_check', { bbmodel_path: '/live/blockbench/tea.bbmodel', glb_path: '/live/blockbench/tea.glb' })
    expect(res.isError).toBe(false)
    const body = parse(res)
    expect(body).toMatchObject({ ok: true, clean: true, findings: [] })
    expect(body.glb.clipNames).toEqual(['Idle', 'Walk'])
    expect(body.bbmodel.cubes).toBe(1)
    expect(body.bbmodel.pivots[0].name).toBe('Arm')
  })

  it('checks a .bbmodel alone', async () => {
    const res = await call('blockbench_check', { bbmodel_path: '/live/blockbench/tea.bbmodel' })
    expect(res.isError).toBe(false)
    expect(parse(res).bbmodel.clipNames).toEqual(['Idle', 'Walk'])
  })

  it('refuses missing paths, paths outside /live and unknown tool names', async () => {
    expect((await call('blockbench_check', {})).isError).toBe(true)
    const missing = await call('blockbench_check', { glb_path: '/live/blockbench/missing.glb' })
    expect(missing.isError).toBe(true)
    expect(missing.content[0].text).toMatch(/not live/)
    const outside = await call('blockbench_register', { id: 'bb-tea', label: 'Tea', bbmodel_path: '/sect/tea.bbmodel', glb_path: '/live/blockbench/tea.glb' })
    expect(outside.isError).toBe(true)
    expect(outside.content[0].text).toMatch(/\/live\//)
    expect(await callBlockbenchTool('not_a_tool', {})).toBeNull()
  })

  it('registers the GLB, its .bbmodel source and an animation asset with the clip names', async () => {
    const res = await call('blockbench_register', {
      id: 'bb-tea', label: 'Tea cup', kind: 'object',
      bbmodel_path: '/live/blockbench/tea.bbmodel', glb_path: '/live/blockbench/tea.glb',
      tool_version: '5.2.4', tags: ['tea'], provenance: { origin: 'test fixture' },
    })
    expect(res.isError).toBe(false)
    const body = parse(res)
    expect(body.ok).toBe(true)
    expect(body.registered.glb).toMatch(/^uaf:bb-tea@[0-9a-f]{64}$/)
    expect(body.registered.source).toMatch(/^uaf:bb-tea-source@[0-9a-f]{64}$/)
    expect(body.registered.animation).toMatch(/^uaf:bb-tea-clips@[0-9a-f]{64}$/)

    const registry = JSON.parse(new TextDecoder().decode(files.get('asset-foundry/registry.json'))) as { assets: Record<string, unknown>[] }
    const model = registry.assets.find((a) => a.id === 'bb-tea')!
    expect(model).toMatchObject({ kind: 'object', label: 'Tea cup', tags: ['blockbench', 'tea'] })
    expect(model.provenance).toMatchObject({ tool: 'blockbench', tool_version: '5.2.4', origin: 'test fixture', source: '/live/blockbench/tea.bbmodel' })
    expect(model.qualification).toMatchObject({ status: 'blockbench check passed' })
    expect((model.revisions as Record<string, unknown>[])[0].path).toBe('/live/blockbench/tea.glb')
    expect((model.revisions as Record<string, unknown>[])[0].by).toBe(STAMP)

    const source = registry.assets.find((a) => a.id === 'bb-tea-source')!
    expect(source).toMatchObject({ kind: 'data' })
    expect((source.revisions as Record<string, unknown>[])[0].path).toBe('/live/blockbench/tea.bbmodel')
    expect((source.revisions as Record<string, unknown>[])[0].by).toBe(STAMP)

    const clips = registry.assets.find((a) => a.id === 'bb-tea-clips')!
    expect(clips).toMatchObject({ kind: 'animation' })
    const spec = (clips.revisions as { spec?: Record<string, unknown> }[])[0].spec!
    expect(spec.source).toBe(body.registered.glb)
    expect(spec.clips).toEqual(['Idle', 'Walk'])
    expect((clips.revisions as Record<string, unknown>[])[0].by).toBe(STAMP)

    const again = parse(await call('blockbench_register', {
      id: 'bb-tea', label: 'Tea cup', kind: 'object',
      bbmodel_path: '/live/blockbench/tea.bbmodel', glb_path: '/live/blockbench/tea.glb',
      tool_version: '5.2.4', tags: ['tea'], provenance: { origin: 'test fixture' },
    }))
    expect(again.registered.glb).toBe(body.registered.glb)
    expect(again.registered.results.glb.same).toBe(true)
  })

  it('refuses a clip mismatch and writes no registry entry', async () => {
    load(bbmodel([{ name: 'Idle' }, { name: 'Pour' }]))
    const res = await call('blockbench_register', {
      id: 'bb-tea', label: 'Tea cup', bbmodel_path: '/live/blockbench/tea.bbmodel', glb_path: '/live/blockbench/tea.glb',
    })
    expect(res.isError).toBe(true)
    const body = parse(res)
    expect(body.ok).toBe(false)
    expect(body.checks.findings.map((f: { code: string }) => f.code)).toContain('clip-missing')
    expect(files.has('asset-foundry/registry.json')).toBe(false)
  })
})
