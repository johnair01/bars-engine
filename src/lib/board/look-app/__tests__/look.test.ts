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
  listOpen: async () => ({ questions: [{ id: 'mr-numbers' }, { id: 'cd-dojo-doors-look-1' },
    { id: 'ff-madi-card-look-1' }, { id: 'ff-madi-card-look-3' }] }),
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
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))
const live = vi.hoisted(() => ({ removeLiveFile: vi.fn(async (p: string) => ({ removed: p })) }))
vi.mock('@/lib/live/store', () => ({
  isText: vi.fn(), listLiveFiles: vi.fn(), livePathError: () => null, liveUrl: vi.fn(), putLiveFile: vi.fn(),
  readLiveFile: vi.fn(), removeLiveFile: live.removeLiveFile, revertLiveFile: vi.fn(),
}))

import { POST } from '@/app/api/mcp/route'
import { lookView, answerBody, elicitModes, signState, readState, moveFromForm, routeMove } from '../view'
import { DeftOptionSchema, ValueDeltaSchema, deftPreflight } from '../deft'

const LOOK = {
  kind: 'questions', look: true, list: 'calrunian-dojo', faces: ['architect', 'diplomat'], lane: 'freebuff',
  q: 'Do the four doors take you to the hall their plaque names?',
  why: 'A real browser walked each door.', why_you: 'You said to merge the stack.',
  lookTitle: 'The four new doors', still: '/board/stills/724db75a756ed448.jpg',
  href: 'https://bars-engine.vercel.app/board/look?t=x&i=724db75a756ed448.jpg',
  options: [
    { v: 'A', label: 'Yes, the doors work (recommended)', c: 'The doors stand.',
      mutation: 'Merge the four-door stack so each door keeps its plaque hall.',
      valueDelta: { direction: 'increase_satisfaction', emotion: 'relief', precedentAwardId: 'records/award-doors-001',
        expectedEffect: 'Wendell walks each door once and finds the named hall.' } },
    { v: 'B', label: 'Rename or re-aim a door', c: 'Say which door.',
      mutation: 'Re-aim the named door to the hall its plaque names, leaving the other three.',
      valueDelta: { direction: 'decrease_dissatisfaction', emotion: 'frustration',
        expectedEffect: 'The mismatched plaque no longer sends a player to the wrong hall.' } },
    { v: 'C', label: 'Something else is off',
      mutation: 'Hold the merge and open one finding on the door that reads wrong.',
      valueDelta: { direction: 'decrease_dissatisfaction', emotion: 'unease',
        expectedEffect: 'The remaining door defect is named before the stack ships.' } },
  ],
  recommended: 'A',
}

// The old rubber-stamp card ff-madi-card-look-1: Approve vs. a blank Steer note, no real mutation or value delta.
const RUBBER = {
  kind: 'questions', look: true, lane: 'freebuff',
  q: 'Madi release text card', lookTitle: "Madi's release and the $260 bills on one card",
  still: 'https://bars-engine.vercel.app/board/stills/578a353d8ae1c96b.jpg',
  options: [
    { v: 'A', label: 'A. Card reads right (recommended)', c: 'Nothing moves.' },
    { v: 'note', label: 'B. Steer it (note)', c: 'Your note changes the text or the amounts.' },
  ],
  recommended: 'A',
}

// The 4-option deft replacement: four named branches, each with exact mutation and value delta.
const DEFT_CARD = {
  ...RUBBER,
  options: [
    { v: 'A', label: 'Send the card as drafted', c: 'The draft goes out as shown.',
      mutation: 'Mark the drafted release card ready and send it to Madi unchanged.',
      valueDelta: { direction: 'increase_satisfaction', emotion: 'relief', precedentAwardId: 'records/award-release-001',
        expectedEffect: 'Madi receives the release card with the bills shown.' } },
    { v: 'B', label: 'Show only the phone bill', c: 'The U-Haul and overdraft lines drop off.',
      mutation: 'Remove the U-Haul and overdraft lines from the card before sending.',
      valueDelta: { direction: 'decrease_dissatisfaction', emotion: 'unease',
        expectedEffect: 'The card no longer exposes lines Madi did not ask to see.' } },
    { v: 'C', label: 'Put the bills on their own card', c: 'Release text and bills split.',
      mutation: 'Split the release text and the $260 bills into two linked cards.',
      valueDelta: { direction: 'increase_satisfaction', emotion: 'clarity',
        expectedEffect: 'Wendell reads the release text apart from the money lines.' } },
    { v: 'D', label: 'Hold the send for his rewrite', c: 'No release goes out.',
      mutation: 'Keep the draft unsent and flag it for Wendell to rewrite the release text.',
      valueDelta: { direction: 'decrease_dissatisfaction', emotion: 'control',
        expectedEffect: 'No draft written by an agent reaches Madi before Wendell edits it.' } },
  ],
}

const rpc = (method: string, params: Record<string, unknown> = {}) => POST({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers({ authorization: 'Bearer menu' }),
  json: async () => ({ jsonrpc: '2.0', id: 7, method, params }),
} as never)
const result = async (res: Response) => (await res.json()).result
const FORM = { 'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } } }

describe('the look card (MCP Apps)', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    docs.clear(); saves.rows.length = 0; ticket.mockClear(); wake.mockClear(); live.removeLiveFile.mockClear()
    docs.set('rows/cd-dojo-doors-look-1', LOOK)
    docs.set('rows/mr-numbers', { kind: 'questions', q: 'Do the numbers stand?', options: [{ v: 'A', label: 'Yes' }] })
  })

  it('lists the tools with the card attached and answer_look hidden from the model', async () => {
    const { tools } = await result(await rpc('tools/list'))
    const show = tools.find((t: { name: string }) => t.name === 'show_look')
    const answer = tools.find((t: { name: string }) => t.name === 'answer_look')
    expect(show._meta.ui.resourceUri).toBe('ui://council-board/look-card.html')
    expect(answer._meta.ui.visibility).toEqual(['app'])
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
    expect(page.text).toContain('Claude Takes It')
    expect(page.text.match(/<\/script>/g)).toHaveLength(2)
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
    // A question with no inline artifact and no deft options bounces instead of drawing; a non-question row is refused.
    const plain = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'mr-numbers' } }))
    expect(plain.isError).toBe(true)
    expect(plain.structuredContent).toMatchObject({ bounced: true, id: 'mr-numbers' })
    expect(plain.structuredContent.delta_note).toContain('artifact_inline')
    docs.set('rows/a-battle', { kind: 'battles' })
    const notQuestion = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'a-battle' } }))
    expect(notQuestion.isError).toBe(true)
  })

  it('show_look bounces a rubber-stamp card back to its lane with a delta_note naming the failed gates', async () => {
    docs.set('rows/ff-madi-card-look-1', RUBBER)
    const r = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'ff-madi-card-look-1' } }))
    expect(r.isError).toBe(true)
    expect(r.structuredContent.bounced).toBe(true)
    expect(r.structuredContent.lane).toBe('freebuff')
    expect(r.structuredContent.delta_note).toContain('delta_note:')
    expect(r.structuredContent.delta_note).toContain('ff-madi-card-look-1')
    expect(r.structuredContent.delta_note).toContain('freebuff')
    expect(r.structuredContent.failedGates).toEqual(expect.arrayContaining(['distinct_options', 'consequence_clarity', 'value_vector_check']))
    expect(r.content[0].text).toContain('LOOK BOUNCED to lane freebuff')
  })

  it('show_look draws the 4-option deft replacement card', async () => {
    docs.set('rows/ff-madi-card-look-3', DEFT_CARD)
    const r = await result(await rpc('tools/call', { name: 'show_look', arguments: { id: 'ff-madi-card-look-3' } }))
    expect(r.isError).toBe(false)
    expect(r.structuredContent.options).toHaveLength(4)
  })

  it('decision_queue names only deft open decisions, bounces failing cards to their lanes, and writes nothing', async () => {
    docs.set('rows/ff-madi-card-look-1', RUBBER)
    const r = await result(await rpc('tools/call', { name: 'decision_queue', arguments: {} }))
    expect(r.isError).toBe(false)
    expect(r.structuredContent.decisions.map((d: { id: string }) => d.id)).toEqual(['cd-dojo-doors-look-1'])
    expect(r.structuredContent.bounced.map((b: { id: string }) => b.id)).toEqual(['mr-numbers', 'ff-madi-card-look-1'])
    expect(r.structuredContent.bounced.every((b: { delta_note: string }) => b.delta_note.startsWith('delta_note: '))).toBe(true)
    expect(r.content[0].text).toContain('If he does not answer')
    expect(r.content[0].text).toContain('show_look')
    expect(r.content[0].text).not.toContain("Madi's release")
    expect(saves.rows).toHaveLength(0)
    docs.set('questions/mr-numbers', { choice: 'A' })
    const after = await result(await rpc('tools/call', { name: 'decision_queue', arguments: {} }))
    expect(after.structuredContent.decisions.map((d: { id: string }) => d.id)).toEqual(['cd-dojo-doors-look-1'])
    expect(after.structuredContent.bounced.map((b: { id: string }) => b.id)).toEqual(['ff-madi-card-look-1'])
  })

  it('decision_queue renders the 4-option deft replacement and not the rubber stamp', async () => {
    docs.set('rows/ff-madi-card-look-1', RUBBER)
    docs.set('rows/ff-madi-card-look-3', DEFT_CARD)
    const r = await result(await rpc('tools/call', { name: 'decision_queue', arguments: {} }))
    expect(r.structuredContent.decisions.map((d: { id: string }) => d.id)).toEqual(['cd-dojo-doors-look-1', 'ff-madi-card-look-3'])
    expect(r.structuredContent.bounced.map((b: { id: string }) => b.id)).toContain('ff-madi-card-look-1')
    expect(r.content[0].text).toContain('ff-madi-card-look-3')
  })

  it('deal_deck deals the open decisions as one hand on the look card, each with its basic move, and writes nothing', async () => {
    const r = await result(await rpc('tools/call', { name: 'deal_deck', arguments: {} }))
    expect(r.isError).toBe(false)
    expect(r._meta).toEqual({ ui: { resourceUri: 'ui://council-board/look-card.html' } })
    const deck = r.structuredContent.deck as { id: string; basicMove: string; link: string }[]
    // mr-numbers has no inline artifact or deft options, so it is not dealt; the deft look is.
    expect(deck.map((c) => c.id)).toEqual(['cd-dojo-doors-look-1'])
    expect(deck[0].basicMove).toBe('showUp')
    expect(deck[0].link).toContain('/board/look/cd-dojo-doors-look-1')
    expect(r.content[0].text).toContain('Show Up: The four new doors')
    expect(saves.rows).toHaveLength(0)
    docs.set('questions/mr-numbers', { choice: 'A' })
    docs.set('questions/cd-dojo-doors-look-1', { choice: 'A' })
    const empty = await result(await rpc('tools/call', { name: 'deal_deck', arguments: { limit: 9 } }))
    expect(empty.structuredContent.deck).toEqual([])
    expect(empty.content[0].text).toContain('The hand is empty')
  })

  it('answer_look saves Claude Takes It as the board does, then makes the ticket and wakes the pickup', async () => {
    const r = await result(await rpc('tools/call', { name: 'answer_look', arguments: { id: 'cd-dojo-doors-look-1', move: 'claude_takes_it' } }))
    expect(r.isError).toBe(false)
    expect(saves.rows).toHaveLength(1)
    expect(saves.rows[0]).toMatchObject({ board: 'council', collection: 'questions', docId: 'cd-dojo-doors-look-1' })
    expect(saves.rows[0].data).toMatchObject({ choice: 'A', steer: '', via: 'claude-look-card' })
    expect(ticket).toHaveBeenCalledOnce()
    expect(wake).toHaveBeenCalledWith('answer to cd-dojo-doors-look-1')
    expect(r.structuredContent.line).toBe('Wendell answered: Yes, the doors work.')
  })

  it('answer_look never replaces an answer he already gave', async () => {
    docs.set('questions/cd-dojo-doors-look-1', { choice: 'B', steer: 'west door' })
    const r = await result(await rpc('tools/call', { name: 'answer_look', arguments: { id: 'cd-dojo-doors-look-1', move: 'claude_takes_it' } }))
    expect(r.isError).toBe(true)
    expect(saves.rows).toHaveLength(0)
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

describe('DeftOption pre-flight', () => {
  it('Zod validates ValueDelta and DeftOption', () => {
    const delta = { direction: 'increase_satisfaction', emotion: 'relief', precedentAwardId: 'records/award-doors-001',
      expectedEffect: 'Wendell walks each door once.' }
    expect(ValueDeltaSchema.safeParse(delta).success).toBe(true)
    expect(ValueDeltaSchema.safeParse({ ...delta, direction: 'sideways' }).success).toBe(false)
    expect(ValueDeltaSchema.safeParse({ ...delta, precedentAwardId: 'records/ticket-1' }).success).toBe(false)
    expect(ValueDeltaSchema.safeParse({ ...delta, emotion: '' }).success).toBe(false)
    expect(ValueDeltaSchema.safeParse({ ...delta, expectedEffect: '' }).success).toBe(false)
    expect(ValueDeltaSchema.safeParse({ ...delta, direction: 'decrease_dissatisfaction' }).success).toBe(true)
    const opt = { v: 'A', label: 'Merge the doors', mutation: 'Merge the four-door stack into main.', valueDelta: delta }
    expect(DeftOptionSchema.safeParse(opt).success).toBe(true)
    expect(DeftOptionSchema.safeParse({ ...opt, mutation: '' }).success).toBe(false)
    expect(DeftOptionSchema.safeParse({ ...opt, valueDelta: undefined }).success).toBe(false)
  })

  it('rejects the old rubber-stamp card ff-madi-card-look-1 with a delta_note naming the failed gates', () => {
    const pre = deftPreflight('ff-madi-card-look-1', RUBBER)
    expect(pre.ok).toBe(false)
    expect(pre.gates.artifact_inline).toBe(true)
    expect(pre.gates.distinct_options).toBe(false)
    expect(pre.gates.consequence_clarity).toBe(false)
    expect(pre.gates.value_vector_check).toBe(false)
    expect(pre.failures.map((f) => f.gate)).toEqual(['distinct_options', 'consequence_clarity', 'value_vector_check'])
    expect(pre.delta_note).toContain('ff-madi-card-look-1')
    expect(pre.delta_note).toContain('freebuff')
    for (const gate of ['distinct_options', 'consequence_clarity', 'value_vector_check']) expect(pre.delta_note).toContain(gate)
  })

  it('rejects a card that describes the artifact in prose and shows nothing inline', () => {
    const row = { ...DEFT_CARD, still: '', href: 'https://example.com/writeup', q: 'The draft card describes what the release says.' }
    const pre = deftPreflight('prose-only-look-1', row)
    expect(pre.ok).toBe(false)
    expect(pre.failures.map((f) => f.gate)).toEqual(['artifact_inline'])
    expect(pre.delta_note).toContain('artifact_inline')
  })

  it('rejects a mutation that says nothing waits on it or points at a closed ticket', () => {
    for (const mutation of ['Nothing waits on it.', 'Close ticket-abcd as closed and merge the stack.']) {
      const row = { ...DEFT_CARD, options: DEFT_CARD.options.map((o, i) => (i === 0 ? { ...o, mutation } : o)) }
      const pre = deftPreflight('bad-mutation-look-1', row)
      expect(pre.ok).toBe(false)
      expect(pre.gates.consequence_clarity).toBe(false)
      expect(pre.delta_note).toContain('consequence_clarity')
    }
  })

  it('passes the 4-option deft replacement card', () => {
    const pre = deftPreflight('ff-madi-card-look-3', DEFT_CARD)
    expect(pre.ok).toBe(true)
    expect(pre.delta_note).toBe('')
    expect(pre.options).toHaveLength(4)
    expect(pre.gates).toEqual({ artifact_inline: true, distinct_options: true, consequence_clarity: true, value_vector_check: true })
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
      choice: '', steer: 'Compost. Stalled: Too big for one card. Keep: the idea, the look. Note: later', savedAt: now.toISOString(), via: 'x',
    } })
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
  it('draws the page with the three moves, or only the answer when answered', () => {
    const open = lookPageHtml(makeView('x-look-1', row, null))
    expect(open).toContain('Claude Takes It'); expect(open).toContain('Turn the helm'); expect(open).toContain('Drop it through')
    const answered = lookPageHtml(makeView('x-look-1', row, { choice: 'a', label: 'Yes' }))
    expect(answered).toContain('Already answered'); expect(answered).not.toContain('Turn the helm')
  })
})
