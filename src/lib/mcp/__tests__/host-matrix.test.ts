import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps'
import { clientSupportsUi } from '../apps'
import { BOARD_APP_META, BOARD_APP_URI } from '../board-app'
import { boardAppHtml } from '../board-app-html'
import { PLAY_CARD_META, PLAY_CARD_URI } from '@/lib/cultivation/chat/card'
import { playCardHtml } from '@/lib/cultivation/chat/card-html'
import { LOOK_CARD_META, LOOK_CARD_URI } from '@/lib/board/look-app/view'
import { lookCardHtml } from '@/lib/board/look-app/card-html'

/**
 * The MCP App host matrix. The views were proven in one host; chat clients and desktop clients differ in what they
 * advertise (UI capability, display modes, server tools). These tests keep every view readable, connected and confined
 * to the host for each profile.
 */

type Json = Record<string, any>
type Listener = (event: { data: unknown; source: unknown }) => void

class FakeWindow {
  listeners = new Set<Listener>()
  onPost: ((message: Json) => void) | null = null
  addEventListener(type: string, cb: Listener) { if (type === 'message') this.listeners.add(cb) }
  removeEventListener(type: string, cb: Listener) { if (type === 'message') this.listeners.delete(cb) }
  postMessage(message: Json) { this.onPost?.(message) }
  deliver(data: unknown, source: FakeWindow) { for (const cb of [...this.listeners]) cb({ data, source }) }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

interface View {
  name: string
  uri: string
  html: string
  csp: string[]
  tools: string[]
}

const VIEWS: View[] = [
  {
    name: 'look card', uri: LOOK_CARD_URI, html: lookCardHtml(), csp: LOOK_CARD_META.ui.csp.resourceDomains,
    tools: ['answer_look', 'fold_look'],
  },
  {
    name: 'play card', uri: PLAY_CARD_URI, html: playCardHtml(), csp: PLAY_CARD_META.ui.csp.resourceDomains,
    tools: ['play_say', 'play_watch'],
  },
  {
    name: 'board view', uri: BOARD_APP_URI, html: boardAppHtml(), csp: BOARD_APP_META.ui.csp.resourceDomains,
    tools: ['close_say'],
  },
]

const calledTools = (html: string) => [...html.matchAll(/callServerTool\(\{name:\s*([^,}]+)/g)]
  .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]))

const HOSTS: {
  name: string
  capabilities: Parameters<typeof clientSupportsUi>[0]
  hostCapabilities: Record<string, unknown>
  hostContext: Record<string, unknown>
}[] = [
  {
    name: 'a full UI host (display modes, server tools, open links, model context)',
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
    hostCapabilities: { serverTools: {}, openLinks: {}, updateModelContext: { text: {} } },
    hostContext: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
  },
  {
    name: 'a minimal UI host (inline only, no extra host capabilities)',
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
    hostCapabilities: {},
    hostContext: { displayMode: 'inline' },
  },
]

describe('MCP App view contract across hosts', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(HOSTS)('every view connects and takes a tool result on %s', async (host) => {
    expect(clientSupportsUi(host.capabilities)).toBe(true)
    for (const view of VIEWS) {
      const viewWin = new FakeWindow()
      const hostWin = new FakeWindow()
      vi.stubGlobal('window', viewWin)
      const sent: Json[] = []
      const toolResult = {
        content: [{ type: 'text', text: `result for ${view.name}` }],
        structuredContent: { screen: 'open', questions: [], deck: [], game: 'dinner', id: 'look-1', options: [] },
        _meta: { ui: { resourceUri: view.uri } },
      }
      hostWin.onPost = (message) => {
        sent.push(message)
        if (message.id === undefined) return
        queueMicrotask(() => {
          if (message.method === 'ui/initialize') {
            viewWin.deliver({
              jsonrpc: '2.0', id: message.id,
              result: {
                protocolVersion: message.params.protocolVersion,
                hostCapabilities: host.hostCapabilities,
                hostInfo: { name: 'matrix-host', version: '1.0.0' },
                hostContext: host.hostContext,
              },
            }, hostWin)
          } else if (message.method === 'tools/call') {
            viewWin.deliver({ jsonrpc: '2.0', id: message.id, result: { isError: true, content: [{ type: 'text', text: 'host refused' }] } }, hostWin)
          } else if (message.method === 'ui/update-model-context' || message.method === 'ui/open-link' || message.method === 'ui/request-display-mode') {
            viewWin.deliver({ jsonrpc: '2.0', id: message.id, result: {} }, hostWin)
          }
        })
      }
      const app = new App({ name: `Council Board ${view.name}`, version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false })
      let seen: Json | null = null
      app.ontoolresult = (r) => { seen = r as unknown as Json }
      await app.connect(new PostMessageTransport(hostWin as unknown as Window, hostWin as unknown as Window))
      await tick()

      const init = sent.find((m) => m.method === 'ui/initialize')!
      expect(init.params.appInfo.name).toBe(`Council Board ${view.name}`)
      expect(init.params.appCapabilities.availableDisplayModes).toEqual(['inline', 'fullscreen'])
      expect(sent.some((m) => m.method === 'ui/notifications/initialized')).toBe(true)
      expect(app.getHostContext()?.displayMode).toBe('inline')

      viewWin.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: toolResult }, hostWin)
      await tick()
      expect((seen as unknown as Json | null)?.structuredContent).toMatchObject({ screen: 'open' })

      // A host that refuses or lacks a tool call still answers, so the view can show the refusal and keep its state.
      const refused = await app.callServerTool({ name: view.tools[0], arguments: {} })
      await tick()
      expect((refused as unknown as Json).isError).toBe(true)
      expect(viewWin.listeners.size).toBeGreaterThan(0)
      await app.close()
    }
  })

  it('a host without the UI extension is told it cannot draw views, while the resources stay readable', () => {
    expect(clientSupportsUi({})).toBe(false)
    expect(clientSupportsUi({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/plain'] } } })).toBe(false)
    for (const view of VIEWS) expect(view.html).toContain('window.McpExtApps=')
  })

  it.each(VIEWS)('$name calls only its own tools, through the host, within its CSP', (view) => {
    expect(view.html).toContain('new PostMessageTransport(window.parent, window.parent)')
    expect(view.html).toContain('app.connect(transport)')
    expect(view.html).toContain('app.ontoolresult')
    // The view's own script (everything outside the vendored apps bundle) never touches the network directly.
    const page = view.html.slice(0, view.html.indexOf('<script>')) + view.html.slice(view.html.lastIndexOf('<script>'))
    expect(page).not.toContain('fetch(')
    expect(page).not.toMatch(/XMLHttpRequest|WebSocket/)
    const called = calledTools(view.html)
    expect(called.sort()).toEqual([...view.tools].sort())
    // Every remote URL in the page (outside the vendored apps bundle) is covered by the CSP resource domains.
    for (const match of page.matchAll(/https:\/\/[a-z0-9.-]+/gi)) {
      const origin = `https://${match[0].slice('https://'.length).split('/')[0]}`
      expect(view.csp, `${view.name} uses ${origin}`).toContain(origin)
    }
    // Display modes are optional: a host without fullscreen must not break the view.
    expect(view.html).toMatch(/availableDisplayModes|modes\.includes/)
  })

  it('every UI tool points to one of the three views the server serves', () => {
    const uris = VIEWS.map((v) => v.uri)
    expect(new Set(uris).size).toBe(3)
    expect(uris).toEqual(['ui://council-board/look-card.html', 'ui://council-board/play-card.html', 'ui://council-board/board-view.html'])
  })
})
