import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sessionWrite } from '../session-write'
import { roundErrors } from '../three-rounds'

const at = (c: string, ext = 'jpg') => `https://bars-engine.vercel.app/board/stills/sha/${c.repeat(64)}.${ext}`
const round = (before: string, after: string, sheet: string, changed = 'the light sits on the person') => ({ before: at(before), after: at(after), sheet: at(sheet), changed })
const three = [round('1', '2', 'a'), round('2', '3', 'b', 'the frame is warm wood'), round('3', '4', 'c', 'the leading bends')]
const look = { kind: 'questions', pass: 'p', faces: ['sage'], look: true, q: 'What percent is the lantern now?', options: [{ v: 'A', label: 'Keep going' }] }
const asset = { ...look, about: 'asset', reference: at('f'), rounds: three, still: at('c') }

function fakeDb() {
  const rows: Record<string, unknown>[] = []
  return { rows, boardSave: {
    findFirst: async ({ where }: { where: Record<string, string> }) => [...rows].reverse().find(r => r.collection === where.collection && r.docId === where.docId) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); return data } } }
}
const post = (data: unknown, db = fakeDb(), docId = 'lantern-look-4') =>
  sessionWrite(db as never, [{ collection: 'rows', docId, data }], false, async () => [], async () => true)

describe('three rounds before he looks', () => {
  it('refuses a character look with no rounds, and lands the same look with its reference and three', async () => {
    const db = fakeDb()
    const bare = await post({ ...look, about: 'asset', still: at('4') }, db, 'hands-look-1')
    expect(bare.written).toEqual([])
    expect(bare.refused[0]).toMatch(/no `reference`.*0 of the 3 rounds.*scripts\/looks\/rounds\.py/)
    expect(db.rows).toHaveLength(0)
    expect((await post(asset, db, 'hands-look-1')).written).toEqual(['rows/hands-look-1'])
  })
  it('asks every new look what it is about', async () => {
    expect((await post({ ...look, still: at('4') })).refused[0]).toMatch(/say what it is `about`/)
  })
  it('refuses two rounds, and takes more than three', () => {
    expect(roundErrors({ ...asset, rounds: three.slice(0, 2), still: at('b') }, null)[0]).toMatch(/2 of the 3/)
    expect(roundErrors({ ...asset, rounds: [...three, round('4', '5', 'd')], still: at('d') }, null)).toEqual([])
  })
  it('does not count a round that changed nothing, skipped a picture or reused a sheet', () => {
    const swap = (i: number, r: object) => roundErrors({ ...asset, rounds: three.map((x, j) => (j === i ? { ...x, ...r } : x)) }, null)[0]
    expect(swap(1, { after: at('2') })).toMatch(/round 2 has the same picture before and after/)
    expect(swap(1, { before: at('9') })).toMatch(/round 2 does not start from the picture round 1 ended on/)
    expect(swap(1, { sheet: at('a') })).toMatch(/round 2's `sheet` is not a new comparison/)
    expect(swap(1, { changed: '' })).toMatch(/round 2 does not say what/)
    expect(swap(2, { after: at('f') })).toMatch(/round 3 uses the reference/)
  })
  it('shows him the sheet with the reference on it', () => {
    expect(roundErrors({ ...asset, still: at('4') }, null)[0]).toMatch(/`still` is not the last round's sheet/)
  })
  it('lets him pick a reference with no rounds, and never for a percent', () => {
    const pick = { ...look, about: 'reference', still: at('4'), q: 'Which lantern should we build toward?' }
    expect(roundErrors(pick, null)).toEqual([])
    expect(roundErrors({ ...pick, q: 'Which one, and what percent is it?' }, null)[0]).toMatch(/asks for a percent/)
  })
  it('asks a look about words or play why it has no reference', () => {
    expect(roundErrors({ ...look, about: 'play' }, null)[0]).toMatch(/why_no_reference/)
    expect(roundErrors({ ...look, about: 'play', why_no_reference: 'He plays a turn; nothing is drawn.' }, null)).toEqual([])
  })
  it('keeps a private drawing off the board: hashes, and a private page to open', () => {
    const p = (c: string) => `sha256:${c.repeat(64)}`
    const rounds = three.map(r => ({ ...r, sheet: p(r.sheet.at(-5)!) }))
    const hidden = { ...asset, reference: p('f'), rounds, still: at('4') }
    expect(roundErrors(hidden, null)[0]).toMatch(/private page/)
    expect(roundErrors({ ...hidden, href: 'https://claude.ai/artifact/abc' }, null)).toEqual([])
  })
  it('leaves a look that was already on the board as it was, and holds one that has met the rule to it', () => {
    expect(roundErrors({ ...look, still: at('4') }, { ...look, still: at('3') })).toEqual([])
    expect(roundErrors({ ...look, still: at('4') }, asset)[0]).toMatch(/`about`/)
  })
})

/** The tool needs OpenCV. A machine without it skips these three; the board's own rule above never does. */
const cv = spawnSync('python3', ['-c', 'import cv2, numpy']).status === 0
describe.skipIf(!cv)('scripts/looks/rounds.py', () => {
  const tool = path.join(process.cwd(), 'scripts/looks/rounds.py')
  const dir = cv ? mkdtempSync(path.join(tmpdir(), 'rounds-')) : ''
  const run = (...a: string[]) => { const r = spawnSync('python3', [tool, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr } }
  if (cv) execFileSync('python3', ['-c', `
import cv2, numpy as np
def lamp(light, name):
    im = np.full((300, 200, 3), 40, np.uint8); cv2.rectangle(im, (50, 60), (150, 250), (light // 3, light // 2, light), -1); cv2.rectangle(im, (50, 60), (150, 250), (30, 60, 90), 8); cv2.imwrite(name, im)
for n, l in (('ref', 250), ('s', 90), ('r1', 130), ('r2', 170), ('bad', 50), ('r3', 215)): lamp(l, n + '.png')`], { cwd: dir })

  it('puts a part made worse on purpose back to its best version, and does not count the round', () => {
    expect(run('start', 'd', '--reference', 'ref.png', '--now', 's.png').code).toBe(0)
    expect(run('round', 'd', '--changed', 'more light', '--now', 'r1.png').code).toBe(0)
    expect(run('round', 'd', '--changed', 'more light again', '--now', 'r2.png').code).toBe(0)
    const worse = run('round', 'd', '--changed', 'made dark on purpose', '--now', 'bad.png')
    expect(worse.code).toBe(3)
    expect(worse.out).toMatch(/PUT BACK/)
    expect(readFileSync(path.join(dir, 'd/best.png')).equals(readFileSync(path.join(dir, 'r2.png')))).toBe(true)
  })
  it('will not close on two rounds or count a picture twice', () => {
    expect(run('close', 'd').out).toMatch(/2 of 3 rounds/)
    expect(run('round', 'd', '--changed', 'nothing', '--now', 'r2.png').out).toMatch(/Nothing changed/)
  })
  it('closes on three with fields the board takes', () => {
    expect(run('round', 'd', '--changed', 'the light fills the pane', '--now', 'r3.png').code).toBe(0)
    const { row, store } = JSON.parse(run('close', 'd').out)
    expect(roundErrors({ ...look, ...row }, null)).toEqual([])
    expect(store).toHaveLength(8)
    expect(JSON.stringify(row)).not.toMatch(/score|percent/)
    const hidden = JSON.parse(run('close', 'd', '--private').out)
    expect(JSON.stringify(hidden)).not.toMatch(/https:/)
    expect(roundErrors({ ...look, ...hidden.row, still: at('4'), href: 'https://claude.ai/artifact/abc' }, null)).toEqual([])
  })
})
