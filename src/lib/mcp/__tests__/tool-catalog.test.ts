import { createHash, createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ asset: { upsert: vi.fn() }, customBar: { findFirst: vi.fn() }, satchelInsightGrant: { upsert: vi.fn() }, player: { findUnique: vi.fn() }, councilMember: { findUnique: vi.fn() }, campaign: { findMany: async () => [] } }))
vi.mock('@/lib/db', () => ({ db: dbm }))

import { POST } from '@/app/api/mcp/route'
import { INSTRUCTIONS } from '@/lib/mcp/council-route-core-a'
import { callsFor } from '@/lib/mcp/loop-tools'
import { allTools, boardTools } from '@/lib/mcp/tool-catalog'
import { toolCategory } from '@/lib/mcp/work-gate'
import { MOVE_RECORD_FIELDS } from '@/lib/board/move-log'
import { withMoveBarTools } from '@/lib/mcp/move-bar-tools'
import { laneOfTool } from '@/lib/work/chatgpt-lane'
import { signJwt } from '@/lib/wa/jwt'

const ORIGIN = 'https://bars-engine.vercel.app'
const oauth = (sub: string, cid: string, scope: string) => {
  const key = createHmac('sha256', process.env.MCP_OAUTH_SECRET!).update('bars-engine mcp-oauth v1').digest('base64url')
  const iat = Math.floor(Date.now() / 1000)
  return signJwt({ typ: 'at', sub, cid, scope, iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat, exp: iat + 3600 }, key)
}
const post = async (token: string, method: string, params: Record<string, unknown> = {}) => (await POST({
  nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: `Bearer ${token}` }),
  json: async () => ({ jsonrpc: '2.0', id: 1, method, params }),
} as never)).json()
const listed = async (token: string) => (await post(token, 'tools/list')).result.tools as { name: string }[]
const named = async (token: string) =>
  JSON.parse((await post(token, 'tools/call', { name: 'whoami', arguments: {} })).result.content[0].text).tools as string[]
const lanesIn = (names: string[]) => [...new Set(names.map(laneOfTool).filter(Boolean))]

beforeEach(() => {
  vi.stubEnv('COUNCIL_MENU_TOKEN', 'menu')
  vi.stubEnv('MCP_OAUTH_SECRET', 'test-oauth-secret-16-chars')
  vi.stubEnv('BARS_PUBLIC_URL', ORIGIN)
  vi.stubEnv('WORK_TOKEN_FREEBUFF', 'fb-lane-key')
  vi.stubEnv('CLAUDE_TEAM_LANE_PLAYER_ID', 'p-admin')
  vi.stubEnv('CLAUDE_TEAM_LANE_CLIENT_SHA256', createHash('sha256').update('claude-client').digest('hex'))
  dbm.player.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    ({ id: where.id, roles: where.id === 'p-admin' ? [{ role: { key: 'admin' } }] : [] }))
  dbm.councilMember.findUnique.mockResolvedValue({
    playerId: 'p-member', role: 'contributor', status: 'active', revokedAt: null, lanes: ['claude'], permissions: [] })
})
afterEach(() => vi.unstubAllEnvs())

describe('one catalog answers tools/list and whoami', () => {
  const callers: [string, () => string][] = [
    ['the council token', () => 'menu'],
    ['a lane token', () => 'fb-lane-key'],
    ['an admin sign-in', () => oauth('p-admin', 'other-client', 'council')],
    ['an admin sign-in on a lane', () => oauth('p-admin', 'claude-client', 'council')],
    ['a read-only sign-in', () => oauth('p-admin', 'other-client', 'council:read')],
    ['an invited member', () => oauth('p-member', 'other-client', 'council:read')],
  ]
  it.each(callers)('gives %s the same names in both', async (_who, token) => {
    const names = (await listed(token())).map((t) => t.name)
    expect(names.length).toBeGreaterThan(5)
    expect(await named(token())).toEqual(names)
  })

  it('names next_move to the council token, the tool whoami had lost', async () => {
    expect(await named('menu')).toContain('next_move')
  })

  it('shows an interactive lane\'s tools only to the client that lane admits', async () => {
    expect(lanesIn(await named(oauth('p-admin', 'claude-client', 'council')))).toEqual(['claude-team'])
    expect(lanesIn(await named(oauth('p-admin', 'other-client', 'council')))).toEqual([])
    expect(lanesIn(await named('menu'))).toEqual([])
  })
})

describe('what every connecting chat is told', () => {
  it('names the charge card that closes a move, and the link for a client that draws none', () => {
    expect(INSTRUCTIONS).toContain('call show_look with the `closingRead.id`')
    expect(INSTRUCTIONS).toContain('closingRead.url')
  })
})

describe('the catalog stays known and small', () => {
  it('has every published tool in the work loop gate\'s table, so refuse mode blocks none by omission', () => {
    expect(allTools().map((t) => t.name).filter((n) => !toolCategory(n).known)).toEqual([])
  })

  // A client that loads the list whole pays for it in every chat. Raise this only for a tool that earns its place;
  // shorten a description or retire a tool first. Measured 2026-12-21: 132,144 characters before the lane tools came out, about 113,500 after.
  it('keeps the council token\'s list under 120,000 characters', async () => {
    expect(JSON.stringify(await listed('menu')).length).toBeLessThan(120_000)
  })

  it('publishes a callable Open Up contract while keeping log_move compact', async () => {
    const tool = (await listed('menu') as { name: string; inputSchema?: { properties: Record<string, { properties?: Record<string, unknown>; items?: unknown; required?: string[] }> } }[]).find((t) => t.name === 'log_move')!
    expect(JSON.stringify(tool).length).toBeLessThan(5_000)
    expect(Object.keys(tool.inputSchema!.properties)).toEqual(expect.arrayContaining([...MOVE_RECORD_FIELDS]))
    const fields = tool.inputSchema!.properties
    expect(fields.workSession.properties).toHaveProperty('sessionKey')
    expect(fields.workSession.properties).toHaveProperty('claimId')
    expect(fields.workSession.properties).toHaveProperty('fencingToken')
    expect(JSON.stringify(fields.interview)).toContain('agent-ouroboros')
    for (const q of ['q1', 'q2', 'q3', 'q4', 'q5', 'q6']) expect(fields.unpacking.properties).toHaveProperty(q)
    expect(fields.unpacking.required).not.toContain('q2')
    expect(fields.unpacking.required).not.toContain('q4')
    for (const field of ['plot', 'chosenBy', 'answeredBy']) expect(fields[field].properties, field).toBeDefined()
    for (const field of ['options', 'feedings']) expect(fields[field].items, field).toBeDefined()
    expect(fields.plot.properties).toHaveProperty('campaign')
    expect(fields.answeredBy.properties).toHaveProperty('q1')
    expect(fields.answeredBy.properties).toHaveProperty('q3')
  })

  it('adds interview when an earlier catalog layer already supplied cites', () => {
    const originalCites = { type: 'array', description: 'Existing client shape' }
    const base = [{ name: 'log_move', description: 'Log a move.', inputSchema: {
      properties: { cites: originalCites }, required: ['ticket', 'move'], additionalProperties: false,
    } }]
    const joined = withMoveBarTools(base).find(t => t.name === 'log_move')!
    expect(joined.inputSchema?.properties?.cites).toBe(originalCites)
    expect(joined.inputSchema?.properties).toHaveProperty('interview')
    expect(joined.inputSchema).toMatchObject({ required: ['ticket', 'move'], additionalProperties: false })
    expect(withMoveBarTools([joined]).find(t => t.name === 'log_move')).toEqual(joined)
  })

  // The list leaves out a hint that restates the protocol default, and never a hint that changes what a client does.
  it('sends no annotation that only restates the protocol default, and keeps every one that differs', async () => {
    const sent = new Map((await listed('menu') as { name: string; annotations?: Record<string, boolean> }[]).map((t) => [t.name, t.annotations]))
    for (const t of boardTools() as { name: string; annotations?: Record<string, boolean> }[]) {
      if (!sent.has(t.name) || !t.annotations) continue
      const differs = Object.entries(t.annotations).filter(([k, v]) => ({ readOnlyHint: false, idempotentHint: false, openWorldHint: true } as Record<string, boolean>)[k] !== v)
      if (differs.length) expect(sent.get(t.name), t.name).toEqual(Object.fromEntries(differs))
      else expect(sent.get(t.name), t.name).toEqual(t.annotations)
    }
  })
})

describe('next_move names the calls that make the move', () => {
  it('gives the BAR then the record, with the frame when it is not root, and tools that exist', () => {
    const calls = callsFor('t1', { frame: 'bar:b1', next: 'cleanUp', needs: [] })
    expect(calls).toEqual([
      { tool: 'create_custom_bar', args: { moveType: 'cleanUp', ticket: 't1', frame: 'bar:b1' } },
      { tool: 'log_move', args: { move: 'cleanUp', ticket: 't1', frame: 'bar:b1' } },
    ])
    expect(callsFor('t1', { frame: 'root', next: 'wakeUp', needs: [] })[1].args).toEqual({ move: 'wakeUp', ticket: 't1' })
    const byName = new Map(boardTools().map((t) => [t.name, t.inputSchema?.properties ?? {}]))
    for (const c of calls) for (const arg of Object.keys(c.args)) expect(byName.get(c.tool), `${c.tool}.${arg}`).toHaveProperty(arg)
  })

  it('names no call for a frame that takes no move', () => {
    expect(callsFor('t1', { frame: 'root', next: 'returned', needs: [] })).toEqual([])
    expect(callsFor('t1', { frame: 'legacy', next: 'composted', needs: [] })).toEqual([])
  })
})

it('exposes private quest BAR preview and grant for the source creator with Council OAuth even when board owner differs', async () => {
  vi.stubEnv('BOARD_OWNER_PLAYER_ID', 'someone-else')
  const owner = oauth('p-admin', 'other-client', 'council')
  const name = 'satchel_insight_grant'
  const barId = 'cmy35xo8z0s8i9o99w5ngrn1t'
  const recipientId = 'cmq44arty0004cw1nd4vg9rme'
  const args = { scope: 'satchel-read', action: 'preview', barId, recipientId }
  for (const token of ['menu', oauth('p-admin', 'other-client', 'council:read'), oauth('p-member', 'other-client', 'council:read')]) {
    expect((await listed(token)).some(t => t.name === name)).toBe(false)
    const denied = await post(token, 'tools/call', { name, arguments: args })
    expect(!!denied.error || denied.result?.isError).toBe(true)
  }
  expect(dbm.customBar.findFirst).not.toHaveBeenCalled()
  expect((await listed(owner)).some(t => t.name === name)).toBe(true)
  dbm.customBar.findFirst.mockResolvedValue({id: barId, title:'demo', description:'private', type:'quest', createdAt:new Date(0), inputs:'[]', assets:[]})
  const preview = await post(owner, 'tools/call', { name, arguments: args })
  const body = JSON.parse(preview.result.content[0].text)
  expect(dbm.customBar.findFirst.mock.calls[0][0].where.creatorId).toBe('p-admin')
  expect(dbm.customBar.findFirst.mock.calls[0][0].where).not.toHaveProperty('type')
  expect(body.revision).toMatch(/^[a-f0-9]{64}$/)
  expect(dbm.satchelInsightGrant.upsert).not.toHaveBeenCalled()
  dbm.satchelInsightGrant.upsert.mockResolvedValue({id:'test-grant', includePrivatePhotos:false})
  const grant = await post(owner, 'tools/call', { name, arguments: {...args, action:'grant', revision:body.revision} })
  expect(JSON.parse(grant.result.content[0].text)).toEqual({ok:true, id:'test-grant', includePrivatePhotos:false, accepted:false})
  const accept = await post(owner, 'tools/call', { name, arguments: {...args, action:'accept', id:'test-grant', includePrivatePhotos:false} })
  expect(accept.result.isError).toBe(true)
})

it('attaches identical private JPEG bytes only from the creator via full Council OAuth', async () => {
  const { setBackend } = await import('@/lib/board/content-store')
  const sharp = (await import('sharp')).default
  const name = 'attach_private_bar_photo'
  const owner = oauth('p-admin', 'other-client', 'council')
  const barId = 'weed'
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'yellow' } }).jpeg().toBuffer()
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const args = { barId, jpegBase64: bytes.toString('base64'), sha256 }
  const call = (token: string, input: Record<string, unknown>) => post(token, 'tools/call', { name, arguments: input })
  dbm.customBar.findFirst.mockReset()
  for (const token of ['menu', 'fb-lane-key', oauth('p-admin', 'other-client', 'council:read')]) {
    expect((await listed(token)).some(t => t.name === name)).toBe(false)
    const r = await call(token, args)
    expect(!!r.error || r.result?.isError).toBe(true)
  }
  expect((await listed(owner)).some(t => t.name === name)).toBe(true)
  for (const bad of [{ sha256: '0'.repeat(64) }, { jpegBase64: args.jpegBase64 + ' ' },
    { referenceId: 'foundry-image-demo' }, { creatorId: 'foreign' }]) {
    expect((await call(owner, { ...args, ...bad })).result.isError).toBe(true)
  }
  expect(dbm.customBar.findFirst).not.toHaveBeenCalled()
  const write = vi.fn()
  try {
    setBackend({ name: 'private fixture', write, read: async () => null })
    dbm.customBar.findFirst.mockResolvedValueOnce(null)
    expect((await call(owner, args)).result.isError).toBe(true)
    expect(dbm.customBar.findFirst).toHaveBeenCalledWith({
      where: { id: barId, creatorId: 'p-admin', visibility: 'private' }, select: { id: true },
    })
    expect(write).not.toHaveBeenCalled()
    dbm.customBar.findFirst.mockResolvedValue({ id: barId })
    const png = await sharp(bytes).png().toBuffer()
    expect((await call(owner, { barId, jpegBase64: png.toString('base64'),
      sha256: createHash('sha256').update(png).digest('hex') })).result.isError).toBe(true)
    expect(write).not.toHaveBeenCalled()
    expect((await call(owner, args)).result.isError).toBe(true)
    expect(dbm.asset.upsert).not.toHaveBeenCalled()
    setBackend({ name: 'private fixture', write, read: async key => {
      const [stored, data] = write.mock.calls.at(-1)!
      return key === stored ? { body: new Response(data).body! } : null
    } })
    dbm.asset.upsert.mockImplementation(({ create }) => create)
    const receipt = JSON.parse((await call(owner, args)).result.content[0].text)
    expect(receipt).toMatchObject({ ok: true, barId, size: bytes.length, sha: sha256 })
    expect(receipt.url).toBe('/api/assets/private-photo?id=' + receipt.id)
    expect(JSON.parse((await call(owner, args)).result.content[0].text)).toEqual(receipt)
    expect(write).toHaveBeenCalledWith('private-bar-photos/' + receipt.id, bytes, 'image/jpeg')
    expect(dbm.asset.upsert.mock.calls[0][0]).toMatchObject({ where: { id: receipt.id },
      create: { type: 'bar_attachment', ownerId: 'p-admin', customBarId: barId, side: 'front' } })
  } finally {
    setBackend(undefined)
  }
})

it('publishes recheckout only to full-scope Board owner OAuth, and rejects extra identity overrides', async () => {
  const name = 'recheckout_test_player'
  const args = { email: 'wa-test-aabbccddeeff@test.invalid', playerId: 'retained-test-actor' }
  vi.stubEnv('BOARD_OWNER_PLAYER_ID', 'p-admin')
  const owner = oauth('p-admin', 'other-client', 'council')
  for (const token of ['menu', 'fb-lane-key', oauth('p-admin', 'other-client', 'council:read'), oauth('p-member', 'other-client', 'council')]) {
    expect((await listed(token)).some(t => t.name === name)).toBe(false)
    const denied = await post(token, 'tools/call', { name, arguments: args })
    expect(!!denied.error || denied.result?.isError).toBe(true)
  }
  expect((await listed(owner)).find(t => t.name === name)).toMatchObject({ inputSchema: {
    required: ['email', 'playerId'], additionalProperties: false,
  } })
  expect((await post(owner, 'tools/call', { name, arguments: { ...args, ownerId: 'other' } })).result.isError).toBe(true)
  expect((await post(owner, 'tools/call', { name, arguments: { email: args.email } })).result.isError).toBe(true)
})
