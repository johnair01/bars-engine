import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callFoundryTool, FOUNDRY_TOOLS } from '../foundry-tools'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('foundry instrument proxy', () => {
  beforeEach(() => {
    process.env.FOUNDRY_TOOLS_URL = 'https://box.example/'
    process.env.FOUNDRY_TOOLS_TOKEN = 'test-token'
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.FOUNDRY_TOOLS_URL
    delete process.env.FOUNDRY_TOOLS_TOKEN
  })

  it('lists four greybox tools with object input schemas', () => {
    expect(FOUNDRY_TOOLS.map((t) => t.name)).toEqual(['greybox_recognize', 'greybox_transform', 'greybox_insert', 'greybox_audit'])
    for (const t of FOUNDRY_TOOLS) expect(t.inputSchema.type).toBe('object')
  })

  it('ignores names that are not its own', async () => {
    expect(await callFoundryTool('post_rows', {})).toBeNull()
  })

  it('posts the arguments with the bearer token and returns the result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { result: { ok: 1 } }))
    vi.stubGlobal('fetch', fetchMock)
    const out = await callFoundryTool('greybox_transform', { space: {}, side: 'x1', delta: 2 })
    expect(out).toEqual({ content: [{ type: 'text', text: JSON.stringify({ ok: 1 }, null, 2) }], isError: false })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://box.example/tool/greybox_transform')
    expect(init.headers.authorization).toBe('Bearer test-token')
    expect(JSON.parse(init.body)).toEqual({ space: {}, side: 'x1', delta: 2 })
  })

  it('says instruments offline when the box is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    const out = await callFoundryTool('greybox_audit', { map: {} })
    expect(out?.isError).toBe(true)
    expect(out?.content[0].text).toMatch(/^instruments offline/)
  })

  it('says instruments offline on a 503 from the proxy in front of the box', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad gateway', { status: 503 })))
    expect((await callFoundryTool('greybox_recognize', { space: {} }))?.content[0].text).toMatch(/^instruments offline/)
  })

  it('says instruments offline when the env is unset, without calling out', async () => {
    delete process.env.FOUNDRY_TOOLS_URL
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect((await callFoundryTool('greybox_recognize', { space: {} }))?.content[0].text).toMatch(/^instruments offline/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns the instrument refusal as a tool error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(422, { error: 'ValueError: Duplicate object identity' })))
    const out = await callFoundryTool('greybox_recognize', { space: {} })
    expect(out).toEqual({ content: [{ type: 'text', text: 'greybox_recognize refused: ValueError: Duplicate object identity' }], isError: true })
  })

  it('names a rejected token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { error: 'unauthorized' })))
    expect((await callFoundryTool('greybox_recognize', { space: {} }))?.content[0].text).toMatch(/token/)
  })
})
