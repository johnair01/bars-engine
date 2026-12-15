import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBlockbenchExport, inspectGlb, parseBbmodel } from '@/lib/blockbench/inspect'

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

const glbDoc = (overrides: Record<string, unknown> = {}) => ({
  asset: { version: '2.0', generator: 'Blockbench 5.2.4' },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [{ name: 'Body', mesh: 0 }, { name: 'Arm', translation: [4, 8, 0] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2 }] }],
  materials: [{}],
  textures: [{}],
  animations: [{ name: 'Idle' }, { name: 'Walk' }],
  ...overrides,
})

const bbmodel = {
  meta: { format_version: '5.0', model_format: 'free', box_uv: false },
  name: 'Tea cup',
  resolution: { width: 64, height: 64 },
  elements: [{
    name: 'cup', from: [0, 0, 0], to: [2, 4, 2], uv_offset: [0, 0],
    faces: { north: { uv: [0, 0, 2, 4], texture: 0 } },
  }],
  outliner: [{ name: 'Arm', origin: [4, 8, 0], rotation: [0, 0, 0], children: ['cup-uuid'] }],
  textures: [{ name: 'tea.png', width: 64, height: 64, uv_width: 64, uv_height: 64 }],
  animations: [{ name: 'Idle' }, { name: 'Walk' }],
}

const ROOT = resolve(__dirname, '../../../..')

describe('Blockbench source and GLB checks', () => {
  it('reads the .bbmodel meta, cubes, pivots, textures and clip names', () => {
    const summary = parseBbmodel(JSON.stringify(bbmodel))
    expect(summary).toMatchObject({
      formatVersion: '5.0', modelFormat: 'free', name: 'Tea cup', resolution: { width: 64, height: 64 },
      cubes: 1, cubesWithUv: 1, groups: 1, clipNames: ['Idle', 'Walk'],
    })
    expect(summary.pivots[0]).toEqual({ name: 'Arm', origin: [4, 8, 0], rotation: [0, 0, 0] })
    expect(summary.textures[0]).toMatchObject({ name: 'tea.png', width: 64, height: 64 })
  })

  it('refuses a source that is not JSON or lacks meta', () => {
    expect(() => parseBbmodel('not json')).toThrow(/not valid JSON/)
    expect(() => parseBbmodel({ elements: [] })).toThrow(/no meta/)
  })

  it('reads GLB UVs, nodes, pivots and clips', () => {
    const glb = inspectGlb(buildGlb(glbDoc({
      meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2 }, { attributes: { POSITION: 0 } }] }],
    })))
    expect(glb).toMatchObject({ version: 2, meshes: 1, primitives: 2, primitivesWithUv: 1, primitivesWithoutUv: 1, textures: 1, materials: 1 })
    expect(glb.generator).toBe('Blockbench 5.2.4')
    expect(glb.nodes.count).toBe(2)
    expect(glb.nodes.names).toEqual(['Body', 'Arm'])
    expect(glb.nodes.withTransform).toBe(1)
    expect(glb.nodes.pivots[0]).toMatchObject({ name: 'Arm', translation: [4, 8, 0] })
    expect(glb.clipNames).toEqual(['Idle', 'Walk'])
  })

  it('refuses a GLB with a bad header, version, length or chunk', () => {
    const good = buildGlb(glbDoc())
    expect(() => inspectGlb(new Uint8Array(4))).toThrow(/not a binary glTF/)
    const badMagic = good.slice(); badMagic[0] = 0
    expect(() => inspectGlb(badMagic)).toThrow(/not a binary glTF/)
    const badVersion = good.slice(); new DataView(badVersion.buffer).setUint32(4, 1, true)
    expect(() => inspectGlb(badVersion)).toThrow(/version 2/)
    const short = good.slice(0, good.length - 4)
    expect(() => inspectGlb(short)).toThrow(/declares a length/)
  })

  it('passes a clean pair: clips match, UVs present, pivots named and transformed', () => {
    const check = checkBlockbenchExport({ bbmodel, glb: buildGlb(glbDoc()) })
    expect(check.ok).toBe(true)
    expect(check.clean).toBe(true)
    expect(check.findings).toEqual([])
  })

  it('refuses a source clip the GLB lacks, and warns on clips the source does not list', () => {
    const missing = checkBlockbenchExport({ bbmodel: { ...bbmodel, animations: [{ name: 'Idle' }, { name: 'Pour' }] }, glb: buildGlb(glbDoc()) })
    expect(missing.ok).toBe(false)
    expect(missing.findings.map((f) => f.code)).toContain('clip-missing')
    const extra = checkBlockbenchExport({ bbmodel: { ...bbmodel, animations: [{ name: 'Idle' }] }, glb: buildGlb(glbDoc()) })
    expect(extra.ok).toBe(true)
    expect(extra.findings.map((f) => f.code)).toContain('clip-extra')
  })

  it('warns when a primitive lacks UVs, a source group lacks a GLB node and pivots are flat', () => {
    const noUv = checkBlockbenchExport({ bbmodel, glb: buildGlb(glbDoc({
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 2 }] }],
    })) })
    expect(noUv.ok).toBe(true)
    expect(noUv.findings.find((f) => f.code === 'uv-missing')?.message).toMatch(/1 of 1/)

    const noPivotNode = checkBlockbenchExport({ bbmodel, glb: buildGlb(glbDoc({ nodes: [{ name: 'Body', mesh: 0 }, { name: 'Other' }] })) })
    expect(noPivotNode.findings.map((f) => f.code)).toEqual(expect.arrayContaining(['pivot-node-missing', 'pivot-transform-missing']))
  })

  it('refuses a GLB with no mesh when the source has cubes, and warns on a rig-only pair', () => {
    const missingMesh = checkBlockbenchExport({ bbmodel, glb: buildGlb(glbDoc({ meshes: [] })) })
    expect(missingMesh.ok).toBe(false)
    expect(missingMesh.findings.map((f) => f.code)).toContain('mesh-missing')
    const rigOnly = checkBlockbenchExport({ bbmodel: { ...bbmodel, elements: [] }, glb: buildGlb(glbDoc({ meshes: [] })) })
    expect(rigOnly.ok).toBe(true)
    expect(rigOnly.findings.map((f) => f.code)).toContain('rig-only-export')
  })

  it('reads the existing tea-drink rig GLB: no mesh, ten Clip_* clips', () => {
    const bytes = readFileSync(resolve(ROOT, 'public/between/m/cult/tea-drink-f.glb'))
    const check = checkBlockbenchExport({ glb: bytes })
    expect(check.glb?.meshes).toBe(0)
    expect(check.glb?.clipNames).toHaveLength(10)
    expect(check.glb?.clipNames).toContain('Clip_sip')
    expect(check.ok).toBe(true)
    expect(check.findings.map((f) => f.code)).toContain('rig-only-export')
  })

  it('reads the existing average-dusk GLB: Idle and Walk clips', () => {
    const bytes = readFileSync(resolve(ROOT, 'public/between/m/dusk/average-dusk.glb'))
    const check = checkBlockbenchExport({ glb: bytes })
    expect(check.glb?.clipNames).toEqual(expect.arrayContaining(['Idle', 'Walk']))
    expect(check.findings.map((f) => f.code)).toContain('uv-missing')
  })
})
