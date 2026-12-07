import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// Nook Asset Decomposition 002: the coins, low table and cushion stand without the Nook, and the Nook still builds them from the factory.
import { makeCoin, makeLowTable, makeCushion, woodMaterials, coinGeometry, coinMaterials, NOOK_COIN_LAYOUT, COIN_REST, RECIPE } from '../../../../public/foundry/coin-table-set/factory.js'

const root = join(__dirname, '../../../..')
const meshes = (g: any) => { const a: any[] = []; g.traverse((o: any) => o.isMesh && a.push(o)); return a }

describe('the coin table set factory', () => {
  it('makes a coin: bronze disc with a square hole and a darker ring on the heads side', () => {
    const c = makeCoin() as any, m = meshes(c)
    expect(c.name).toBe('Coin'); expect(m).toHaveLength(2)
    expect(m[0].material.color.getHex()).toBe(0xa8743a); expect(m[1].material.color.getHex()).toBe(0x5e3a18)
    expect(m[1].position.y).toBeCloseTo(0.0062)
  })
  it('makes a low table on three legs, top at 0.32 m, origin on the floor', () => {
    const t = makeLowTable() as any, m = meshes(t)
    expect(m).toHaveLength(4); expect(t.userData.top).toBe(m[0]); expect(t.position.y).toBe(0)
    expect(m[0].position.y).toBeCloseTo(RECIPE.table.height - RECIPE.table.topThickness / 2)
    expect(m[0].material.color.getHex()).toBe(0x7a5032); expect(m[1].material.color.getHex()).toBe(0x4f321e)
  })
  it('makes a plum cushion standing on the floor', () => {
    const c = makeCushion() as any, m = meshes(c)
    expect(m).toHaveLength(1); expect(m[0].material.color.getHex()).toBe(0x8a3a70); expect(m[0].position.y).toBeCloseTo(0.07)
  })
  it('makes independent instances, and lets the caller share geometry and materials as the Nook does', () => {
    const a = makeLowTable() as any, b = makeLowTable() as any
    expect(a.userData.top.material).not.toBe(b.userData.top.material)
    const geo = coinGeometry(), mats = coinMaterials(), c1 = makeCoin({ geo, mats }) as any, c2 = makeCoin({ geo, mats }) as any
    expect(c1.children[0].geometry).toBe(c2.children[0].geometry); expect(c1.children[0].material).toBe(c2.children[0].material)
    const w = woodMaterials(); expect((makeLowTable({ mats: w }) as any).userData.top.material).toBe(w.wood)
  })
  it('keeps the Nook\'s layout and rest height', () => {
    expect(NOOK_COIN_LAYOUT).toEqual([[-0.1, 0.05, 0.4], [0.06, 0.12, 1.1], [0.12, -0.06, 2.2]]); expect(COIN_REST).toBe(0.005)
  })
})

describe('the Nook still uses it', () => {
  const src = readFileSync(join(root, 'public/between/coin-table.js'), 'utf8')
  it('builds table, cushion and coins from the factory and keeps placement, glow and casting in the table', () => {
    expect(src).toContain('makeLowTable({ mats: woodMats })'); expect(src).toContain('makeCushion()'); expect(src).toContain('makeCoin({ geo: coinGeo, mats: coinMats })')
    expect(src).toContain('NOOK_COIN_LAYOUT.forEach'); expect(src).toContain('const glow = new THREE.PointLight(0xffc890')
    expect(src).not.toContain('new THREE.CylinderGeometry(TR, TR + 0.03, 0.06, 28)'); expect(src).not.toContain('color: 0xa8743a')
  })
})
