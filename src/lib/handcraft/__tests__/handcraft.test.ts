// The handcraft banks (public/handcraft, MIT, Kevin Ngo 2026) fitted to each figure's swapped MPFB hands: every bank decodes to
// 15 unit rotations a frame, every take has the events grip work reaches for, and a transition ends on the baked pose exactly.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
// @ts-expect-error three ships no types in this repo
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import * as HC from '../../../../public/handcraft/handcraft.js'

const DIR = path.join(process.cwd(), 'public/handcraft')
const banks = readdirSync(path.join(DIR, 'banks')).filter((f) => f.endsWith('.json'))
const read = (f: string) => HC.readBank(JSON.parse(readFileSync(path.join(DIR, 'banks', f), 'utf8')))
const person = (bank: { bones: string[] }) => ({ bones: Object.fromEntries(['R', 'L'].flatMap((s) => bank.bones.map((n) => [`${s}_${n}`, new THREE.Object3D()]))) })

type Q = { angleTo(q: Q): number; dot(q: Q): number; clone(): Q; copy(q: Q): Q }

describe('handcraft', () => {
  it('keeps the MIT license beside the vendored code', () => {
    expect(readFileSync(path.join(DIR, 'vendor/LICENSE'), 'utf8')).toMatch(/MIT License[\s\S]*Kevin Ngo/)
  })
  it('has a bank for each fitted figure', () => {
    expect(banks.sort()).toEqual(['sect-man-a.json', 'sect-woman-b.json', 'sect-woman-c.json', 'village-joiner.json', 'vsix-gate.json', 'vsix-joiner.json', 'vsix-lamp.json', 'vsix-road.json', 'vsix-seed.json', 'vsix-tea.json'])
  })
  it.each(banks)('%s decodes to its takes, both hands, as unit rotations on the 15 finger bones', (f) => {
    const bank = read(f)
    expect(bank.bones).toEqual(['Index1', 'Index2', 'Index3', 'Mid1', 'Mid2', 'Mid3', 'Ring1', 'Ring2', 'Ring3', 'Pinky1', 'Pinky2', 'Pinky3', 'Thumb1', 'Thumb2', 'Thumb3'])
    expect(Object.keys(bank.clips)).toHaveLength(f === 'sect-woman-b.json' ? 34 : 32) // Sect Woman B also carries Token, for the Go stone
    for (const [name, c] of Object.entries(bank.clips) as [string, { q: Float32Array; frames: number; last: number; events: { t: number }[] }][]) {
      expect(c.q.length, name).toBe(c.frames * 15 * 4)
      expect(c.last, name).toBeGreaterThan(1)
      let worst = 0
      for (let i = 0; i < c.q.length; i += 4) worst = Math.max(worst, Math.abs(Math.hypot(c.q[i], c.q[i + 1], c.q[i + 2], c.q[i + 3]) - 1))
      expect(worst, name).toBeLessThan(0.001)
      for (const e of c.events) expect(e.t).toBeLessThanOrEqual(c.last)
    }
  })
  it('names the events grip work holds a take at', () => {
    const bank = read('sect-woman-b.json')
    expect(HC.events(bank, 'Cup', 'R').map((e: { label: string }) => e.label)).toContain('Balance')
    expect(HC.holdPose(bank, 'Handle', 'R', 'Close')).toHaveLength(15)
    expect(() => HC.holdPose(bank, 'Handle', 'R', 'No such event')).toThrow()
  })
  it.each(banks)('%s moves smoothly: no joint turns over 21 degrees between 30 fps frames', (f) => {
    // The fastest authored move (the catch in Line) turns 19.3 degrees; the fitter alone popped a thumb 36 (2026-12-23).
    const bank = read(f)
    for (const [name, c] of Object.entries(bank.clips) as [string, { q: Float32Array; frames: number }][]) {
      let worst = 0
      for (let fr = 0; fr < c.frames - 1; fr++) for (let k = 0; k < 15; k++) {
        let d = 0; for (let i = 0; i < 4; i++) d += c.q[(fr * 15 + k) * 4 + i] * c.q[((fr + 1) * 15 + k) * 4 + i]
        worst = Math.max(worst, 2 * Math.acos(Math.min(1, Math.abs(d))))
      }
      expect(worst, f + ' ' + name).toBeLessThan((21 * Math.PI) / 180)
    }
  })
  it('sets the left and right hands from their own takes', () => {
    const bank = read('sect-woman-c.json'), p = person(bank)
    HC.setFingers(p, 'L', HC.holdPose(bank, 'Cup', 'L', 'Balance'), bank)
    expect(p.bones.L_Index1.quaternion.equals(new THREE.Quaternion())).toBe(false)
    expect(p.bones.R_Index1.quaternion.equals(new THREE.Quaternion())).toBe(true)
  })
  it('ends a transition exactly on the target pose', () => {
    const bank = read('village-joiner.json'), p = person(bank)
    const to = HC.holdPose(bank, 'Pinch', 'R', 'Pinch'), from = HC.holdPose(bank, 'Cup', 'R', 'Spread')
    HC.setFingers(p, 'R', from, bank)
    expect(1 - Math.abs(HC.poseOf(p, 'R', bank, () => HC.setFingers(p, 'R', to, bank))[3].dot(to[3]))).toBeLessThan(1e-6)
    const g = HC.transition(p, 'R', bank, from, to, 0.5)
    for (let i = 0; i < 40 && !g.done; i++) g.update(1 / 60)
    expect(g.done).toBe(true)
    to.forEach((q: Q, i: number) => expect(1 - Math.abs(p.bones['R_' + bank.bones[i]].quaternion.dot(q))).toBeLessThan(1e-6))
  })
  it('plays a take on a hand and fades in from the pose it held', () => {
    const bank = read('sect-woman-b.json'), p = person(bank)
    const g = HC.playTake(p, 'R', bank, 'Wave')
    g.update(0.001)
    expect(p.bones.R_Index1.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.2)
    for (let i = 0; i < 400 && !g.done; i++) g.update(1 / 60)
    expect(g.done).toBe(true)
  })
  it('ships the build scripts that made the banks', () => {
    for (const f of ['build-banks.mjs', 'export-hands.mjs', 'export-lib.mjs']) expect(existsSync(path.join(process.cwd(), 'scripts/handcraft', f))).toBe(true)
  })
})
