// The Go stone (public/go): the stone's surface, the drawn model, the surface contact measure on known cases, and the point names.
import { readFileSync } from 'node:fs'
import path from 'node:path'
// @ts-expect-error three ships no types in this repo
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import * as S from '../../../../public/go/stone.js'
import * as C from '../../../../public/go/contact.js'

const GO = path.join(process.cwd(), 'public/go')
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
// a stand-in hand: loose triangles, each on its own named bone, posed as they lie
const hand = (tris: { part: string; at: [number, number, number][] }[]) => {
  const pts = tris.flatMap((t) => t.at.map((p) => v(...p)))
  return { mesh: { matrixWorld: new THREE.Matrix4(), updateMatrixWorld() {}, getVertexPosition: (i: number, o: { copy(p: unknown): unknown }) => o.copy(pts[i]) }, count: pts.length, tris: tris.map((t, i) => ({ part: t.part, v: [i * 3, i * 3 + 1, i * 3 + 2] })) }
}
// a pad: a tall triangle standing `gap` metres off the stone's rim at an angle, its corners 8 mm apart or more
const pad = (part: string, deg: number, gap: number) => {
  const r = S.STONE.a + gap, c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), p = (y: number, t: number): [number, number, number] => [r * c - t * s, y, r * s + t * c]
  return { part, at: [p(-0.006, -0.006), p(-0.006, 0.006), p(0.012, 0)] }
}
const I = new THREE.Matrix4()

describe('go stone', () => {
  it('has an exact surface: zero on the outline, true distance off the crown and the rim', () => {
    for (const [r, y] of S.stoneProfile()) expect(Math.abs(S.stoneSDF(r, y, 0))).toBeLessThan(1e-9)
    expect(S.stoneSDF(0, 0.0045 + 0.003, 0)).toBeCloseTo(0.003, 9)
    expect(S.stoneSDF(0, 0, 0.011 + 0.002)).toBeCloseTo(0.002, 9)
    expect(S.stoneSDF(0, 0, 0)).toBeCloseTo(-0.0045, 9)
  })
  it.each(['stone-black', 'stone-white'])('%s.glb is drawn on the surface that is measured', (f) => {
    const b = readFileSync(path.join(GO, f + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()), a = j.accessors[j.meshes[0].primitives[0].attributes.POSITION], w = j.bufferViews[a.bufferView], o = 28 + n + (w.byteOffset || 0) + (a.byteOffset || 0), st = w.byteStride || 12
    let worst = 0
    for (let i = 0; i < a.count; i++) worst = Math.max(worst, Math.abs(S.stoneSDF(b.readFloatLE(o + i * st), b.readFloatLE(o + i * st + 4), b.readFloatLE(o + i * st + 8))))
    expect(worst).toBeLessThan(1e-6)
  })
  it('reads skin between its points: a pad 0.2 mm off touches, though every point of it is over 1 mm away', () => {
    const t = pad('Index3', 0, 0.0002)
    expect(Math.min(...t.at.map((p) => S.stoneSDF(...p)))).toBeGreaterThan(0.001)
    expect(C.readParts(hand([t]), I, S.stoneSDF).Index3.d).toBeCloseTo(0.0002, 4)
  })
  it('calls a good hold held and names what is wrong with a bad one', () => {
    const read = (a: [number, number], b: [number, number]) => C.stoneHold(hand([pad('Thumb3', ...a), pad('Index3', ...b)]), I, S.stoneSDF)
    expect(read([0, 0.0001], [180, 0.0001])).toMatchObject({ held: true, why: [] })
    expect(read([0, 0.003], [180, 0]).why).toEqual(['thumb off'])
    expect(read([0, 0], [180, 0.002]).why).toEqual(['index off'])
    expect(read([0, 0], [90, 0]).why).toEqual(['not opposed'])
    expect(read([0, -0.002], [180, 0]).why).toContain('Thumb3 sunk in')
  })
  it('names points from the player: A1 is near and left, J9 far and right, and there is no I', () => {
    expect(S.pointXZ('E5')).toEqual({ x: 0, z: 0 })
    expect(S.pointXZ('A1').x).toBeLessThan(0)
    expect(S.pointXZ('A1').z).toBeLessThan(0)
    for (const c of 'ABCDEFGHJ') for (let r = 1; r <= 9; r++) { const { x, z } = S.pointXZ(c + r); expect(S.nearestPoint(x, z)).toBe(c + r) }
    for (const bad of ['I5', 'A0', 'A10', 'K1']) expect(() => S.pointXZ(bad)).toThrow()
  })
  it('calls the player\'s clamp held only with the middle finger on top and the index underneath', () => {
    // a flat fingertip lying over (+1) or under (-1) the stone, `gap` metres off its crown, `x` metres off its middle
    const tip = (part: string, side: 1 | -1, gap: number, x = 0) => ({ part, at: [[x - 0.006, side * (S.STONE.h + gap), -0.006], [x + 0.006, side * (S.STONE.h + gap), -0.006], [x, side * (S.STONE.h + gap), 0.008]] as [number, number, number][] })
    const read = (...tris: ReturnType<typeof tip>[]) => C.clampHold(hand(tris), I, S.stoneSDF, { step: 0.0005 })
    expect(read(tip('Mid3', 1, 0.0001), tip('Index3', -1, 0.0001))).toMatchObject({ held: true, why: [] })
    expect(read(tip('Mid3', 1, 0.002), tip('Index3', -1, 0)).why).toEqual(['middle off'])
    expect(read(tip('Mid3', 1, 0), tip('Index3', -1, 0.002)).why).toEqual(['index off'])
    expect(read(tip('Mid3', 1, 0), tip('Index3', 1, 0)).why).toContain('index not underneath')
    expect(read(tip('Mid3', 1, -0.002), tip('Index3', -1, 0)).why).toContain('Mid3 sunk in')
  })
  it('tips a stone with its lowest edge always on the board', () => {
    for (const deg of [0, 15, 30, 52.12]) {
      const M = S.stoneTilt(deg); let low = Infinity
      for (const [r, y] of S.stoneProfile(60, 24)) for (const z of [r, -r]) low = Math.min(low, v(0, y, z).applyMatrix4(M).y)
      expect(low).toBeCloseTo(-S.STONE.h, 5)
    }
    expect(v(0, 0, -1).transformDirection(S.stoneTilt(30)).y).toBeLessThan(0) // the far side goes down
  })
})
