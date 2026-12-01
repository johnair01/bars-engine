import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// Nook Asset Decomposition 001: the Record Book factory stands without the Nook, and the Nook still builds its book from it.
import { makeRecordBook, PLACEMENTS, RECIPE } from '../../../../public/foundry/record-book/factory.js'

const root = join(__dirname, '../../../..')
const calls: string[] = []
const makeCanvas = (w: number, h: number) => ({ width: w, height: h, getContext: () => new Proxy({}, { get: (_t, k) => { calls.push(String(k)); return () => {} }, set: () => true }) })

describe('the record book factory', () => {
  it('builds with no DOM, room, hearth or shelf', () => {
    const b = makeRecordBook({ makeCanvas }) as any
    expect(b.name).toBe('RecordBook')
    const meshes: any[] = []; b.traverse((o: any) => o.isMesh && meshes.push(o))
    expect(meshes).toHaveLength(8) // two covers, two blocks, two pages, spine, ribbon
    expect(meshes.filter(m => m.material.map)).toHaveLength(2)
    expect(b.scale.x).toBe(1); expect(b.rotation.x).toBe(0) // intrinsic frame: no placement
    expect(calls.length).toBeGreaterThan(0) // the page textures were drawn through the injected canvas
  })
  it('keeps the approved colours and proportions', () => {
    const b = makeRecordBook({ makeCanvas }) as any, hex: number[] = []
    b.traverse((o: any) => o.isMesh && hex.push(o.material.color.getHex()))
    expect(hex).toContain(0x2b4a78); expect(hex).toContain(0xa0302a); expect(hex).toContain(0xe8dcc0)
    expect(RECIPE.cover).toEqual([0.2, 0.012, 0.27]); expect(PLACEMENTS.nook).toEqual({ scale: 1.35, tiltX: 0.55 })
  })
  it('makes independent instances', () => {
    const a = makeRecordBook({ makeCanvas }) as any, c = makeRecordBook({ makeCanvas }) as any
    a.position.set(2, 0, 0)
    expect(c.position.x).toBe(0); expect(a.children[0].children[0].material).not.toBe(c.children[0].children[0].material)
  })
  it('places by caller: the same recipe lies flat on a table or props up in the Nook', () => {
    expect((makeRecordBook({ makeCanvas, placement: PLACEMENTS.table }) as any).rotation.x).toBe(0)
    expect((makeRecordBook({ makeCanvas, placement: PLACEMENTS.nook }) as any).rotation.x).toBe(0.55)
  })
})

describe('opening and closing', () => {
  it('open = 1 is the approved open book and open = 0 lies closed', () => {
    const o = makeRecordBook({ makeCanvas }) as any, c = makeRecordBook({ makeCanvas, open: 0 }) as any
    expect(o.userData.open).toBe(1); expect(c.userData.open).toBe(0)
    const L = (b: any) => b.children.find((x: any) => x.name === 'LeftHalf'), Rt = (b: any) => b.children.find((x: any) => x.name === 'RightHalf')
    expect(Rt(o).rotation.z).toBeCloseTo(0.16); expect(L(o).rotation.z).toBeCloseTo(-0.16); expect(Rt(o).position.y).toBe(0)
    expect(Rt(c).rotation.z).toBeCloseTo(Math.PI); expect(L(c).rotation.z).toBeCloseTo(0); expect(Rt(c).position.y).toBeCloseTo(0.047)
  })
  it('setOpen moves one book between the two forms and clamps', () => {
    const b = makeRecordBook({ makeCanvas }) as any
    b.userData.setOpen(-3); expect(b.userData.open).toBe(0); b.userData.setOpen(0.5); expect(b.userData.open).toBe(0.5); b.userData.setOpen(9); expect(b.userData.open).toBe(1)
    const sp = b.children.find((x: any) => x.geometry && x.geometry.type === 'CylinderGeometry'); expect(sp.scale.x).toBe(1)
  })
})

describe('the Nook still uses it', () => {
  const src = readFileSync(join(root, 'public/between/coin-table.js'), 'utf8')
  it('builds the book from the factory and keeps hit-box and placement in the table', () => {
    expect(src).toContain('makeRecordBook({ placement: PLACEMENTS.nook })')
    expect(src).toContain('const bk = book(place.book, place.bookYaw)')
    expect(src).toContain('hitBox')
    expect(src).not.toContain('const cloth = new THREE.MeshStandardMaterial({ color: 0x2b4a78')
  })
})
