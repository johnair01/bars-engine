import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps'

type Json = Record<string, any>
type Listener = (event: { data: unknown; source: unknown }) => void

/** A minimal Window pair: the view listens on `viewWin`, and sends to its parent (`hostWin`). */
class FakeWindow {
  listeners = new Set<Listener>()
  onPost: ((message: Json) => void) | null = null
  addEventListener(type: string, cb: Listener) { if (type === 'message') this.listeners.add(cb) }
  removeEventListener(type: string, cb: Listener) { if (type === 'message') this.listeners.delete(cb) }
  postMessage(message: Json) { this.onPost?.(message) }
  deliver(data: unknown, source: FakeWindow) { for (const cb of [...this.listeners]) cb({ data, source }) }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('MCP App view handshake through App and PostMessageTransport', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('completes ui/initialize and initialized, takes a tool result, and calls play_say through the host', async () => {
    const viewWin = new FakeWindow()
    const hostWin = new FakeWindow()
    vi.stubGlobal('window', viewWin)
    const hostMessages: Json[] = []
    let nextToolResult: Json = {
      content: [{ type: 'text', text: 'BAR "dinner": not planted yet.' }],
      structuredContent: { kind: 'play-card', game: 'dinner', phase: 'seed', digest: 'seed-digest', moves: [{ n: 1, id: 'plant' }] },
      _meta: { ui: { resourceUri: 'ui://council-board/play-card.html' } },
    }

    hostWin.onPost = (message) => {
      hostMessages.push(message)
      queueMicrotask(() => {
        if (message.id === undefined) return
        if (message.method === 'ui/initialize') {
          viewWin.deliver({
            jsonrpc: '2.0', id: message.id,
            result: {
              protocolVersion: message.params.protocolVersion,
              hostCapabilities: { serverTools: {}, openLinks: {}, updateModelContext: { text: {} } },
              hostInfo: { name: 'test-host', version: '1.0.0' },
              hostContext: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
            },
          }, hostWin)
        } else if (message.method === 'tools/call') {
          viewWin.deliver({ jsonrpc: '2.0', id: message.id, result: nextToolResult }, hostWin)
        } else if (message.method === 'ui/update-model-context') {
          viewWin.deliver({ jsonrpc: '2.0', id: message.id, result: {} }, hostWin)
        }
      })
    }

    const app = new App(
      { name: 'Council Board play card', version: '1.0.0' },
      { availableDisplayModes: ['inline', 'fullscreen'] },
      { autoResize: false },
    )
    let seen: Json | null = null
    app.ontoolresult = (result) => { seen = result as unknown as Json }
    const transport = new PostMessageTransport(
      hostWin as unknown as Window, hostWin as unknown as Window,
    )
    await app.connect(transport)
    await tick()

    const init = hostMessages.find((m) => m.method === 'ui/initialize')!
    expect(init).toMatchObject({
      jsonrpc: '2.0',
      params: {
        appInfo: { name: 'Council Board play card', version: '1.0.0' },
        appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
      },
    })
    expect(typeof init.params.protocolVersion).toBe('string')
    expect(hostMessages.some((m) => m.method === 'ui/notifications/initialized')).toBe(true)

    viewWin.deliver({
      jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: nextToolResult,
    }, hostWin)
    await tick()
    expect((seen as Json | null)?.structuredContent).toMatchObject({ game: 'dinner', phase: 'seed', digest: 'seed-digest' })

    nextToolResult = {
      content: [{ type: 'text', text: 'You chose Plant this BAR.' }],
      structuredContent: { kind: 'play-card', game: 'dinner', phase: 'planted', digest: 'planted-digest', moves: [{ n: 1, id: 'plant' }] },
    }
    const answer = await app.callServerTool({
      name: 'play_say', arguments: { game: 'dinner', say: '1', digest: 'seed-digest' },
    })
    await tick()

    const call = hostMessages.find((m) => m.method === 'tools/call')!
    expect(call.params).toMatchObject({ name: 'play_say', arguments: { game: 'dinner', say: '1', digest: 'seed-digest' } })
    expect((answer as unknown as { structuredContent?: Json }).structuredContent).toMatchObject({ phase: 'planted', digest: 'planted-digest' })
    await app.close()
  })
})
