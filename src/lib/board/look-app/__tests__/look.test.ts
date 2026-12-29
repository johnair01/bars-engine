import { beforeEach, describe, expect, it, vi } from 'vitest'

// The look card's tools through the board MCP route: show_look, answer_look, ask_look (elicitation), the confirm
// before remove_live_file, and the ui:// page itself.
vi.mock('server-only', () => ({}))
const saves = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      saves.rows.push(data); return { receivedAt: new Date('2026-11-25T15:00:00Z') }
    }) },
  },
}))
const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>())
vi.mock('@/lib/board/store', () => ({
  latestDoc: async (_b: string, c: string, id: string) => docs.get(`${c}/${id}`) ?? null,
}))
vi.mock('@/lib/board/mcp-reads', () => ({
  listOpen: async () => ({ questions: [{ id: 'mr-numbers' }, { id: 'cd-dojo-doors-look-1' }] }),
  readAnswers: async (ids: string[]) => ids.map((id) => {
    const a = docs.get(`questions/${id}`)
    return a ? { id, state: 'answered', choice: a.choice, label: 'Yes, the doors work', steer: a.steer } : { id, state: 'open' }
  }),
  checkVisible: vi.fn(),
}))
const ticket = vi.hoisted(() => vi.fn(async () => ({ id: 't1', lane: 'claude', state: 'ready', created: true })))
vi.mock('@/lib/work/from-save', () => ({ ticketFromSave: ticket }))
const wake = vi.hoisted(() => vi.fn())
vi.mock('@/lib/work/wake', () => ({ wakePickupAfter: wake }))
vi.mock('@/lib/board/ready-drafts', () => ({ readyDraftsAfterSave: vi.fn() }))
const writeRowEdges = vi.hoisted(() => vi.fn(async () => null))
vi.mock('@/lib/board/edges-db', () => ({ writeRowEdges }))
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))
const recorded = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@/lib/board/closing-read-db', () => ({ recordClosingRead: recorded, askClosingRead: vi.fn(), askMoveCharge: vi.fn() }))
const live = vi.hoisted(() => ({ removeLiveFile: vi.fn(async (p: string) => ({ removed: p })) }))
vi.mock('@/lib/live/store', () => ({
  isText: vi.fn(), listLiveFiles: vi.fn(), livePathError: () => null, liveUrl: vi.fn(), putLiveFile: vi.fn(),
  readLiveFile: vi.fn(), removeLiveFile: live.removeLiveFile, revertLiveFile: vi.fn(),
}))

vi.mock('@/lib/mcp-oauth', async (orig) => ({
  ...(await orig<typeof import('@/lib/mcp-oauth')>()),
  oauthConfigured: () => true,
  verifyAccessToken: (t: string) => t === 'owner-token' ? { playerId: 'owner-1', clientId: 'claude.ai', scope: 'council' } : null,
}))

import { POST } from '@/app/api/mcp/route'
import { lookView, answerBody, elicitModes, signState, readState, moveFromForm, routeMove, foldBody, foldedSupersedes, supersedesOf } from '../view'

const LOOK = {
  kind: 'questions', look: true, list: 'calrunian-dojo', faces: ['architect', 'diplomat'],
  q: 'Do the four doors take you to the hall their plaque names?',
  why: 'A real browser walked each door.', why_you: 'You said to merge the stack.',
  lookTitle: 'The four new doors', still: '/board/stills/724db75a756ed448.jpg',
  href: 'https://bars-engine.vercel.app/board/look?t=x&i=724db75a756ed448.jpg',
  options: [
    { v: 'A', label: 'Yes, the doors work (recommended)', c: 'The doors stand.' },
    { v: 'B', label: 'Rename or re-aim a door', c: 'Say which door.' },
    { v: 'C', label: 'Something else is off' },
  ],
  recommended: 'A',
}

const rpc = (method: string, params: Record<string, unknown> = {}, token = 'menu') => POST({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers({ authorization: `Bearer ${token}` }),
  json: async () => ({ jsonrpc: '2.0', id: 7, method, params }),
} as never)
const result = async (res: Response) => (await res.json()).result
const tool = async (name: string, args: Record<string, unknown>, token = 'owner-token') =>
  result(await rpc('tools/call', { name, arguments: args }, token))
const answer = (args: Record<string, unknown>, token?: string) =>
  tool('answer_look', { id: 'cd-dojo-doors-look-1', move: 'claude_takes_it', ...args }, token)
/** The press seal show_look hands the card for this look. */
const sealOf = async (id = 'cd-dojo-doors-look-1') => (await tool('show_look', { id }))._meta['council-board/press'][id] as string
const RULING = { via: 'chat:claude.ai', artifactShown: true, quotedAuthority: 'Claude takes it, save that.' }
const FORM = { 'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } } }

describe('the look card (MCP Apps)', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    process.env.BOARD_OWNER_PLAYER_ID = 'owner-1'
    docs.clear(); saves.rows.length = 0; ticket.mockClear(); wake.mockClear(); live.removeLiveFile.mockClear()
    docs.set('rows/cd-dojo-doors-look-1', LOOK)
    docs.set('rows/mr-numbers', { kind: 'questions', q: 'Do the numbers stand?', options: [{ v: 'A', label: 'Yes' }] })
  })

  it('lists the tools with the card attached and answer_look open to the card and to a chat ruling', async () => {
    const { tools } = await result(await rpc('tools/list'))
    const show = tools.find((t: { name: string }) => t.name === 'show_look')
    const answer = tools.find((t: { name: string }) => t.name === 'answer_look')
    const fold = tools.find((t: { name: string }) => t.name === 'fold_look')
    expect(show._meta.ui.resourceUri).toBe('ui://council-board/look-card.html')
    expect(answer._meta.ui.visibility).toEqual(['model', 'app'])
    expect(Object.keys(answer.inputSchema.properties)).toEqual(expect.arrayContaining(['via', 'artifactShown', 'quotedAuthority', 'press']))
    expect(answer.description).not.toMatch(/never calls it/i)
    expect(fold._meta.ui.visibility).toEqual(['app'])
    expect(tools.some((t: { name: string }) => t.name === 'ask_look')).toBe(true)
  })

  it('serves the card as an MCP App page that lets in only the board and the fonts', async () => {
    const init = await result(await rpc('initialize', { protocolVersion: '2025-06-18' }))
    expect(init.capabilities.resources).toBeDefined()
    const { resources } = await result(await rpc('resources/list'))
    expect(resources[0]).toMatchObject({ uri: 'ui://council-board/look-card.html', mimeType: 'text/html;profile=mcp-app' })
    const read = await result(await rpc('resources/read', { uri: 'ui://council-board/look-card.html' }))
    const page = read.contents[0]
    expect(page.mimeType).toBe('text/html;profile=mcp-app')
    expect(page._meta.ui.csp.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
    expect(page.text).toContain('window.McpExtApps=')
    expect(page.text).toContain('cardMoves.mount')
    expect(page.text.match(/<\/script>/g)).toHaveLength(3)
    expect(page.text).toContain('Fold into another look')
    expect(page.text).toContain("'fold_look'")
    const missing = await (await rpc('resources/read', { uri: 'ui://elsewhere' })).json()
    expect(missing.error.code).toBe(-32602)
  })

  it('show_look draws the newest open look, skipping rows that are not looks', async () => {
    const r = await result(await rpc('tools/call', { name: 'show_look', arguments: {} }))
    expect(r.isError).toBe(false)
    expect(r.structuredContent).toMatchObject({
      id: 'cd-dojo-doors-look-1', face: 'architect', trim: '#e8873a', deck: 'Calrunian Dojo', recommended: 'A',
      still: 'https://bars-engine.vercel.app/board/stills/724db75a756ed448.jpg', answered: null,
    })
    expect(r.structuredContent.options[0]).toEqual({ v: 'A', label: 'Yes, the doors work', detail: 'The doors stand.', recommended: true })
    expect(r.content[0].text).toContain('Picture: https://bars-engine.vercel.app/board/stills/')
    // A question without a picture draws as a card by id (decision_queue relies on it); a non-question row is refused.
    const plain = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'mr-numbers' } }))
    expect(plain.isError).toBe(false)
    expect(plain.structuredContent).toMatchObject({ id: 'mr-numbers', still: '' })
    docs.set('rows/a-battle', { kind: 'battles' })
    const notQuestion = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'a-battle' } }))
    expect(notQuestion.isError).toBe(true)
  })

  it('decision_queue names the open decisions with what they unblock and the timeout default, and writes nothing', async () => {
    const r = await result(await rpc('tools/call', { name: 'decision_queue', arguments: {} }))
    expect(r.isError).toBe(false)
    expect(r.structuredContent.decisions.map((d: { id: string }) => d.id)).toEqual(['mr-numbers', 'cd-dojo-doors-look-1'])
    expect(r.content[0].text).toContain('If he does not answer')
    expect(r.content[0].text).toContain('show_look')
    expect(saves.rows).toHaveLength(0)
    docs.set('questions/mr-numbers', { choice: 'A' })
    const after = await result(await rpc('tools/call', { name: 'decision_queue', arguments: {} }))
    expect(after.structuredContent.decisions.map((d: { id: string }) => d.id)).toEqual(['cd-dojo-doors-look-1'])
  })

  it('deal_deck deals the open decisions as one hand on the look card, each with its basic move, and writes nothing', async () => {
    const r = await result(await rpc('tools/call', { name: 'deal_deck', arguments: {} }))
    expect(r.isError).toBe(false)
    expect(r._meta).toEqual({ ui: { resourceUri: 'ui://council-board/look-card.html' } })
    const deck = r.structuredContent.deck as { id: string; basicMove: string; link: string }[]
    expect(deck.map((c) => c.id)).toEqual(['mr-numbers', 'cd-dojo-doors-look-1'])
    expect(deck[1].basicMove).toBe('showUp')
    expect(deck[1].link).toContain('/board/look/cd-dojo-doors-look-1')
    expect(r.content[0].text).toContain('Show Up: The four new doors')
    expect(saves.rows).toHaveLength(0)
    docs.set('questions/mr-numbers', { choice: 'A' })
    docs.set('questions/cd-dojo-doors-look-1', { choice: 'A' })
    const empty = await result(await rpc('tools/call', { name: 'deal_deck', arguments: { limit: 9 } }))
    expect(empty.structuredContent.deck).toEqual([])
    expect(empty.content[0].text).toContain('The hand is empty')
  })

  it('a press on the card saves as the board does, then makes the ticket and wakes the pickup', async () => {
    const press = await sealOf()
    // A press with an open note, or with choices that do not validate, saves nothing.
    for (const bad of [{ move: 'steer', note: 'nicer' }, { play: { move: 'other-ways', own_words: 'nicer' } }])
      expect((await tool('answer_look', { id: 'cd-dojo-doors-look-1', press, ...bad })).isError).toBe(true)
    expect(saves.rows).toHaveLength(0)
    const r = await tool('answer_look', { id: 'cd-dojo-doors-look-1', press, play: { move: 'yes', ways: ['A'] } })
    expect(r.isError).toBe(false)
    expect(saves.rows).toHaveLength(1)
    expect(saves.rows[0]).toMatchObject({ board: 'council', collection: 'questions', docId: 'cd-dojo-doors-look-1' })
    expect(saves.rows[0].data).toMatchObject({ choice: 'A', steer: '', via: 'claude-look-card' })
    expect(ticket).toHaveBeenCalledOnce()
    expect(wake).toHaveBeenCalledWith('answer to cd-dojo-doors-look-1')
    expect(r.structuredContent.line).toBe('Wendell pressed "Yes, ship it" on cd-dojo-doors-look-1, answering: Yes, the doors work.')
  })

  it('a press on a charge card writes his charge record and opens no work ticket', async () => {
    recorded.mockClear()
    const id = 'move-charge-t1-growup-1'
    docs.set(`rows/${id}`, { kind: 'questions', cardKind: 'charge', q: 'How did it land?', closingRead: { ticket: 't1', reads: {} } })
    const r = await tool('answer_look', { id, press: await sealOf(id), play: { move: 'charge', charges: [{ feeling: 'Frustration', strength: 4 }] } })
    expect(r.isError).toBe(false)
    expect(saves.rows).toHaveLength(1)
    expect(recorded).toHaveBeenCalledWith(expect.anything(), id, expect.objectContaining({ cardMove: 'charge', charges: [{ feeling: 'Frustration', strength: 4 }] }))
    expect(ticket).not.toHaveBeenCalled()
    expect(wake).not.toHaveBeenCalled()
  })

  it('a chat ruling under his sign-in saves his quoted words and who carried them', async () => {
    const r = await answer(RULING)
    expect(r.isError).toBe(false)
    expect(saves.rows[0].source).toBe('mcp:oauth:owner-1@claude.ai')
    expect(saves.rows[0].data).toMatchObject({ choice: 'A', via: 'chat:claude.ai', artifactShown: true,
      quotedAuthority: 'Claude takes it, save that.' })
  })

  it('refuses an agent token, even with his words or a real press seal', async () => {
    const press = await sealOf()
    for (const args of [{}, RULING, { press }]) {
      const r = await answer(args, 'menu')
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toMatch(/board owner's own/)
    }
    const anonymous = await rpc('tools/call', { name: 'answer_look', arguments: { id: 'cd-dojo-doors-look-1', move: 'compost', ...RULING } }, 'nobody')
    expect(anonymous.status).toBe(401)
    expect(saves.rows).toHaveLength(0)
    const shown = await tool('show_look', { id: 'cd-dojo-doors-look-1' }, 'menu')
    expect(shown._meta['council-board/press']).toBeUndefined()
  })

  it('refuses his sign-in without his words, without the card shown, or with a seal for another look', async () => {
    expect((await answer({})).content[0].text).toMatch(/artifactShown/)
    expect((await answer({ quotedAuthority: 'yes' })).content[0].text).toMatch(/artifactShown/)
    expect((await answer({ artifactShown: true })).content[0].text).toMatch(/quotedAuthority/)
    expect((await answer({ press: await sealOf('mr-numbers') })).content[0].text).toMatch(/too old/)
    expect((await answer({ press: 'forged.seal' })).isError).toBe(true)
    expect(saves.rows).toHaveLength(0)
  })

  it('keeps the press seals out of what the model reads', async () => {
    const shown = await tool('show_look', { id: 'cd-dojo-doors-look-1' })
    const seal = shown._meta['council-board/press']['cd-dojo-doors-look-1']
    expect(JSON.stringify([shown.content, shown.structuredContent])).not.toContain(seal)
    const deck = await tool('deal_deck', {})
    expect(Object.keys(deck._meta['council-board/press'])).toContain('cd-dojo-doors-look-1')
  })

  it('answer_look never replaces an answer he already gave', async () => {
    docs.set('questions/cd-dojo-doors-look-1', { choice: 'B', steer: 'west door' })
    const r = await answer(RULING)
    expect(r.isError).toBe(true)
    expect(saves.rows).toHaveLength(0)
  })

  it('fold_look folds the extra look into the canonical look and saves its compost answer', async () => {
    docs.set('rows/dup-madi-look-1', { ...LOOK, q: 'Duplicate ask' })
    docs.set('rows/canon-madi-look-1', { ...LOOK, q: 'Canonical ask', supersedes: ['older-look-0'] })
    const r = await result(await rpc('tools/call', { name: 'fold_look', arguments: { id: 'dup-madi-look-1', into: 'canon-madi-look-1' } }))
    expect(r.isError).toBe(false)
    expect(r.structuredContent).toMatchObject({ folded: 'dup-madi-look-1', into: 'canon-madi-look-1' })
    const saved = saves.rows.map((x) => ({ c: x.collection, id: x.docId, d: x.data as Record<string, unknown> }))
    const canon = saved.find((x) => x.c === 'rows' && x.id === 'canon-madi-look-1')
    const dup = saved.find((x) => x.c === 'rows' && x.id === 'dup-madi-look-1')
    const answer = saved.find((x) => x.c === 'questions' && x.id === 'dup-madi-look-1')
    expect(canon?.d.supersedes).toEqual(['older-look-0', 'dup-madi-look-1'])
    expect(dup?.d.foldedInto).toBe('canon-madi-look-1')
    expect(answer?.d).toMatchObject({ via: 'board-look-fold' })
    expect(String(answer?.d.steer)).toContain('Folded into canon-madi-look-1')
    expect(writeRowEdges).toHaveBeenCalledWith(expect.anything(), 'canon-madi-look-1', expect.objectContaining({ supersedes: ['older-look-0', 'dup-madi-look-1'] }), 'board-look-fold')
    // A look already answered cannot be folded again, and the canonical look must still be open.
    docs.set('questions/dup-madi-look-1', { steer: 'done' })
    const again = await result(await rpc('tools/call', { name: 'fold_look', arguments: { id: 'dup-madi-look-1', into: 'canon-madi-look-1' } }))
    expect(again.isError).toBe(true)
  })

  it('ask_look asks in a form when the client takes elicitation, and saves only what he sends back', async () => {
    const first = await result(await rpc('tools/call', { name: 'ask_look', arguments: { id: 'cd-dojo-doors-look-1' }, _meta: FORM }))
    expect(first.resultType).toBe('input_required')
    expect(first.inputRequests.answer.params.mode).toBe('form')
    expect(first.inputRequests.answer.params.requestedSchema.properties.answer.oneOf.map((o: { const: string }) => o.const))
      .toEqual(['A', 'B', 'C', '__compost'])
    const again = await result(await rpc('tools/call', {
      name: 'ask_look', arguments: { id: 'cd-dojo-doors-look-1' }, _meta: FORM, requestState: first.requestState,
      inputResponses: { answer: { action: 'accept', content: { answer: 'B', note: 'The west door should land at the tea library.' } } },
    }))
    expect(again.isError).toBe(false)
    expect(saves.rows[0].data).toMatchObject({ choice: 'B', steer: 'The west door should land at the tea library.', via: 'claude-ask-form' })
  })

  it('ask_look saves nothing on a decline or a forged state, and gives words to a client with no elicitation', async () => {
    const first = await result(await rpc('tools/call', { name: 'ask_look', arguments: {}, _meta: FORM }))
    const declined = await result(await rpc('tools/call', { name: 'ask_look', arguments: {}, requestState: first.requestState,
      inputResponses: { answer: { action: 'decline' } } }))
    expect(declined.content[0].text).toContain('Nothing was saved')
    const forged = await result(await rpc('tools/call', { name: 'ask_look', arguments: {}, requestState: signState({ t: 'ask_look', id: 'cd-dojo-doors-look-1' }, 'not-the-key'),
      inputResponses: { answer: { action: 'accept', content: { answer: 'A' } } } }))
    expect(forged.isError).toBe(true)
    const plain = await result(await rpc('tools/call', { name: 'ask_look', arguments: {} }))
    expect(plain.resultType).toBe('complete')
    expect(plain.content[0].text).toContain('cannot ask him in a form')
    expect(saves.rows).toHaveLength(0)
  })

  it('remove_live_file asks first when the client takes elicitation, and removes only on his yes', async () => {
    const ask = await result(await rpc('tools/call', { name: 'remove_live_file', arguments: { path: 'dojo/index.html' }, _meta: FORM }))
    expect(ask.resultType).toBe('input_required')
    expect(live.removeLiveFile).not.toHaveBeenCalled()
    const no = await result(await rpc('tools/call', { name: 'remove_live_file', arguments: { path: 'dojo/index.html' },
      requestState: ask.requestState, inputResponses: { confirm: { action: 'accept', content: { remove: false } } } }))
    expect(no.content[0].text).toContain('stays live')
    expect(live.removeLiveFile).not.toHaveBeenCalled()
    const otherPath = await result(await rpc('tools/call', { name: 'remove_live_file', arguments: { path: 'dojo/map.json' },
      requestState: ask.requestState, inputResponses: { confirm: { action: 'accept', content: { remove: true } } } }))
    expect(otherPath.isError).toBe(true)
    await rpc('tools/call', { name: 'remove_live_file', arguments: { path: 'dojo/index.html' },
      requestState: ask.requestState, inputResponses: { confirm: { action: 'accept', content: { remove: true } } } })
    expect(live.removeLiveFile).toHaveBeenCalledWith('dojo/index.html')
  })

  it('remove_live_file works as before for a client with no elicitation (the box agents)', async () => {
    await rpc('tools/call', { name: 'remove_live_file', arguments: { path: 'dojo/index.html' } })
    expect(live.removeLiveFile).toHaveBeenCalledWith('dojo/index.html')
  })
})

describe('the look card as data', () => {
  const v = lookView('cd-dojo-doors-look-1', LOOK, null)
  const now = new Date('2026-11-25T15:00:00Z')

  it('routes every decision to one basic move: named first, a look is Show Up, then blocker, research, capacity, else Open Up', () => {
    expect(routeMove('cd-dojo-doors-look-1', LOOK)).toBe('showUp')
    expect(routeMove('x-q-1', { kind: 'questions', move: 'growUp', look: true })).toBe('growUp')
    expect(routeMove('x-q-1', { kind: 'questions', q: 'Should the labels be corrected to match your approval?' })).toBe('cleanUp')
    expect(routeMove('x-q-1', { kind: 'questions', q: 'Which tickets are blocked by the box?' })).toBe('cleanUp')
    expect(routeMove('x-q-1', { kind: 'questions', q: 'Should we research how ChatGPT writes image prompts?' })).toBe('wakeUp')
    expect(routeMove('x-q-1', { kind: 'questions', q: 'Do we build the tool that bakes clips?' })).toBe('growUp')
    expect(routeMove('pl-founders-names-1', { kind: 'questions', q: 'Which five of these eight past guests get the invite?' })).toBe('openUp')
    expect(v.basicMove).toBe('showUp')
  })

  it('Steer needs a way or a note, and only this look\'s options', () => {
    expect(answerBody(v, { move: 'steer' }, 'x', now)).toEqual({ error: 'Steer needs a way picked or a note' })
    expect(answerBody(v, { move: 'steer', choice: 'Z' }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'steer', choice: 'C' }, 'x', now))
      .toEqual({ body: { choice: 'C', steer: 'Steer: Something else is off.', savedAt: now.toISOString(), via: 'x' } })
  })

  it('Compost names why it stalled and what to keep, as the board writes it', () => {
    expect(answerBody(v, { move: 'compost' }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'compost', stall: 'too_big', keep: ['idea', 'look'], note: 'later' }, 'x', now)).toEqual({ body: {
      choice: '', steer: 'Compost. Stalled: Too big for one card. Keep: the idea, the look. Note: later', cardMove: 'compost', note: 'later', savedAt: now.toISOString(), via: 'x',
    } })
  })

  it('folds an extra look into a canonical look and saves that extra as composted', () => {
    expect(supersedesOf({ supersedes: 'a' })).toEqual(['a'])
    expect(foldedSupersedes({ supersedes: ['a'] }, 'b')).toEqual(['a', 'b'])
    expect(foldedSupersedes({ supersedes: ['a'] }, 'a')).toEqual(['a'])
    const body = foldBody('ff-madi-card-look-1', now)
    expect(body).toEqual({ steer: 'Compost. Stalled: Superseded by another project. Folded into ff-madi-card-look-1.',
      savedAt: now.toISOString(), via: 'board-look-fold' })
    expect(lookView('x-look-1', LOOK, null, [], [{ id: 'ff-madi-card-look-1', title: 'Canonical', ask: 'Keep?' }]).foldInto[0].id)
      .toBe('ff-madi-card-look-1')
  })

  it('reads elicitation modes from the request alone', () => {
    expect(elicitModes({})).toEqual({ form: false, url: false })
    expect(elicitModes({ _meta: { 'io.modelcontextprotocol/clientCapabilities': { elicitation: {} } } })).toEqual({ form: true, url: false })
    expect(elicitModes({ _meta: { 'io.modelcontextprotocol/clientCapabilities': { elicitation: { url: {} } } } })).toEqual({ form: false, url: true })
  })

  it('a request state expires and cannot be altered', () => {
    const st = signState({ t: 'ask_look', id: 'x' }, 'k', 0)
    expect(readState(st, 'k', 1000)).toMatchObject({ t: 'ask_look', id: 'x' })
    expect(readState(st, 'k', 31 * 60 * 1000)).toBeNull()
    const [, mac] = st.split('.')
    expect(readState(Buffer.from(JSON.stringify({ t: 'ask_look', id: 'y', exp: 9e15 })).toString('base64url') + '.' + mac, 'k', 1000)).toBeNull()
  })

  it('a form answer of the recommended option with no note is Claude Takes It', () => {
    expect(moveFromForm(v, { answer: 'A' })).toEqual({ move: 'claude_takes_it' })
    expect(moveFromForm(v, { answer: 'A', note: 'and add a sign' })).toMatchObject({ move: 'steer', choice: 'A' })
    expect(moveFromForm(v, { answer: '__compost', stall: 'lost_charge' })).toMatchObject({ move: 'compost', stall: 'lost_charge' })
  })
})

import { lookPageHtml, lookUrl, validLookId } from '../link'
import { lookView as makeView } from '../view'

describe('look deep link', () => {
  const row = { kind: 'questions', look: true, q: 'Do the doors work?', lookTitle: 'Doors', faces: ['regent'],
    options: [{ v: 'a', label: 'A. Yes (recommended)' }, { v: 'b', label: 'B. No' }], recommended: 'a' }
  it('builds the url and checks ids', () => {
    expect(lookUrl('cd-dojo-doors-look-1')).toBe('https://bars-engine.vercel.app/board/look/cd-dojo-doors-look-1')
    expect(validLookId('cd-look-1')).toBe(true)
    expect(validLookId('../x')).toBe(false)
  })
  it('draws the page with the buttons of its kind, or only the answer when answered', () => {
    const open = lookPageHtml(makeView('x-look-1', row, null))
    expect(open).toContain('id="moves"'); expect(open).toContain('"cardKind":"judge"'); expect(open).toContain('Yes, with this change')
    const answered = lookPageHtml(makeView('x-look-1', row, { choice: 'a', label: 'Yes' }))
    expect(answered).toContain('"answered":{"choice":"a"')
  })
  it('hands the page the looks it can fold into, and posts the fold to the look page', () => {
    const canon = [{ id: 'ff-madi-card-look-1', title: 'Canonical card', ask: 'Keep this?' }]
    const open = lookPageHtml(makeView('x-look-1', row, null, [], canon))
    expect(open).toContain('Fold into another look')
    expect(open).toContain('"foldInto":[{"id":"ff-madi-card-look-1"')
    expect(open).toContain("action:'fold'")
  })
})
