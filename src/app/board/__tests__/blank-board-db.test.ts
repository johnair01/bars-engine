import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * Quest 1, "the Council Board page is a blank template", on a real local database: with no board data file in the pushed
 * content, the page's source names nobody, the lists come from the store, and an agent reads the decision a bulk `logged`
 * stamp covers. Needs the whole schema: BLANK_BOARD_TEST_DATABASE_URL, from `scripts/local/dev.sh env`.
 */
vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.BLANK_BOARD_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => ({ id: 'owner', name: 'Ada Example' }) }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => true }))

import { GET as page } from '../council/route'
import { GET as data } from '../data.js/route'
import { readAnswers } from '@/lib/board/mcp-reads'
import { notesIn, carry } from '@/lib/board/blank/whole'
import { listDoc } from '@/lib/board/blank/lists'
import { latestDocs } from '@/lib/board/store'

describe.skipIf(!PG)('the blank Council Board on a real local database', () => {
  const run = randomUUID().slice(0, 8), source = `blank-${run}`, card = `card-${run}`
  const notes = Array.from({ length: 31 }, (_, i) => ({ text: `note ${i} ${run}`, record: `ledger/${i}.json`, date: '2026-10-04' }))
  let db: PrismaClient, dir: string
  const req = (p: string) => new NextRequest(`http://localhost${p}`)
  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes board saves: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    dir = mkdtempSync(path.join(tmpdir(), 'blank-board-'))
    mkdirSync(path.join(dir, 'board'))
    writeFileSync(path.join(dir, 'board/council-board.html'), '<!doctype html><html><head><title>Council Board</title></head><body><script src="/board/data.js"></script></body></html>')
    vi.stubEnv('NODE_ENV', 'development') // the content store reads a folder only there
    vi.stubEnv('BOARD_CONTENT_DIR', dir)
    const save = (collection: string, docId: string, d: object, at: string) => db.boardSave.create({ data: { board: 'council', collection, docId, data: d, receivedAt: new Date(at), source } })
    await save('rows', card, { kind: 'questions', q: 'Which way?' }, '2026-10-01T00:00:00Z')
    await save('rows', `open-${run}`, { kind: 'questions', q: 'And this one?' }, '2026-12-01T00:00:00Z')
    await save('records', `resolved-questions-${card}`, { kind: 'resolved', name: `questions/${card}`, path: 'x.json', body: JSON.stringify({ decision: 'left', recorded: '2026-10-04' }) }, '2026-10-04T00:00:00Z')
    await save('resolved', `questions--${card}`, { kind: 'questions', id: card, decision: 'logged', recorded: '2026-11-11' }, '2026-11-11T00:00:00Z')
    for (const d of [listDoc('projects', [{ id: `project-${run}` }]), listDoc('sheet_order', { [`sheet-${run}`]: [`open-${run}`, `late-${run}`] }), ...carry(notes)]) await save('records', d.docId, d.data, '2099-01-01T00:00:00Z')
  })
  afterAll(async () => {
    await db.boardSave.deleteMany({ where: { source } })
    await db.$disconnect(); rmSync(dir, { recursive: true }); vi.unstubAllEnvs()
  })

  it('serves a page whose source holds nobody\'s name or card', async () => {
    const html = await (await page(req('/board/council'))).text()
    expect(html).toContain('<title>Council Board</title>')
    expect(html).not.toMatch(/wendell|ada example|\btrig_\w{8}/i)
    expect(html).not.toContain(run)
  })
  it('serves the lists, the account and the open cards from the store, and leaves the settled one out', async () => {
    const s = await (await data(req('/board/data.js'))).text()
    const got = JSON.parse(s.slice(s.indexOf('=') + 1).trim().replace(/;$/, ''))
    expect(got.projects).toEqual([{ id: `project-${run}` }])
    expect(got.account).toMatchObject({ name: 'Ada Example' })
    expect(got.questions.map((q: { id: string }) => q.id)).toContain(`open-${run}`)
    expect(got.questions.map((q: { id: string }) => q.id)).not.toContain(card)
  })
  it('a question saved now stands in its deck on the next load, and no deck is saved', async () => {
    const decks = async () => { const s = await (await data(req('/board/data.js'))).text(); return JSON.parse(s.slice(s.indexOf('=') + 1).trim().replace(/;$/, '')).decks }
    const mine = (d: { decks: { id: string; order: string[] }[] }) => d.decks.find((x) => x.id === `sheet-${run}`)?.order
    expect(mine(await decks())).toEqual([`open-${run}`])
    await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: `late-${run}`, data: { kind: 'questions', q: 'New?' }, receivedAt: new Date(), source } })
    expect(mine(await decks())).toEqual([`open-${run}`, `late-${run}`])
    expect(await db.boardSave.count({ where: { source, docId: 'board-list-decks' } })).toBe(0)
  })
  it('an agent reads the decision under the stamp, and every steer note whole', async () => {
    expect((await readAnswers([card]))[0]).toMatchObject({ state: 'answered', choice: 'left' })
    const held = notesIn((await latestDocs('council', { recordKinds: ['steer-note'] })).records as never).filter((n) => n.text.endsWith(run))
    expect(held).toHaveLength(31)
    expect(held).toEqual(expect.arrayContaining(notes))
  })
})
