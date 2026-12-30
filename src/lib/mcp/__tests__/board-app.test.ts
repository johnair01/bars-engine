import { describe, expect, it } from 'vitest'
import { BOARD_APP_META, BOARD_APP_URI, boardScreen, withBoardScreen } from '../board-app'
import { boardAppHtml, readBoardResource } from '../board-app-html'

const ok = (data: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], isError: false })

describe('the Council Board MCP App screens as data', () => {
  it('builds the open screen from list_open, keeping its failed reads named', () => {
    const screen = boardScreen('open', {
      asOf: '2026-12-27T12:00:00.000Z', totalQuestions: 1,
      questions: [{ id: 'q1', q: 'Which door?', kind: 'questions' }], battleTurns: [], readyTickets: { claude: { count: 0, tickets: [] } },
      failed: [{ read: 'list_open', detail: 'no store' }],
    })
    expect(screen).toMatchObject({ screen: 'open', totalQuestions: 1, questions: [{ id: 'q1', q: 'Which door?' }], failed: [{ read: 'list_open' }] })
  })

  it('builds the rows screen with one entry per id, keeping a missing row as null', () => {
    const screen = boardScreen('rows', {
      collection: 'rows', docs: { a: { kind: 'questions', q: 'Ship?' }, b: null },
      postedVia: { a: 'mcp:test', b: null }, savedAt: { a: '2026-12-27T10:00:00.000Z', b: null },
    })
    expect(screen).toMatchObject({
      screen: 'rows', collection: 'rows',
      rows: [
        { id: 'a', data: { kind: 'questions', q: 'Ship?' }, postedVia: 'mcp:test', savedAt: '2026-12-27T10:00:00.000Z' },
        { id: 'b', data: null, postedVia: null, savedAt: null },
      ],
    })
  })

  it('builds the answers, decisions and close screens', () => {
    expect(boardScreen('answers', { answers: [{ id: 'q1', state: 'answered', label: 'Yes' }] }))
      .toEqual({ screen: 'answers', answers: [{ id: 'q1', state: 'answered', label: 'Yes' }] })
    expect(boardScreen('decisions', { decisions: [{ id: 'q1', ask: 'Which?' }] }))
      .toEqual({ screen: 'decisions', decisions: [{ id: 'q1', ask: 'Which?' }] })
    expect(boardScreen('close', { date: '2026-12-27', status: 'open', move: 'glass', text: 'Close text', error: 'bad reply' }))
      .toEqual({ screen: 'close', date: '2026-12-27', status: 'open', move: 'glass', text: 'Close text', error: 'bad reply' })
  })

  it('attaches the screen and the view uri to a tool result, and leaves a refused result unchanged', () => {
    const withScreen = withBoardScreen('answers', ok({ answers: [{ id: 'q1', state: 'open' }] }))
    expect(withScreen.content).toHaveLength(1)
    expect(withScreen.structuredContent).toEqual({ screen: 'answers', answers: [{ id: 'q1', state: 'open' }] })
    expect(withScreen._meta).toEqual({ ui: { resourceUri: BOARD_APP_URI } })
    const refused = { content: [{ type: 'text', text: 'read_answers needs ids' }], isError: true }
    expect(withBoardScreen('answers', refused)).toBe(refused)
    const notJson = { content: [{ type: 'text', text: 'plain words' }], isError: false }
    expect(withBoardScreen('open', notJson)).toBe(notJson)
  })
})

describe('the Council Board view page', () => {
  it('serves the MCP App page through the ext-apps transport with the board CSP', () => {
    const res = readBoardResource(BOARD_APP_URI)
    expect(res?.contents[0]).toMatchObject({ uri: BOARD_APP_URI, mimeType: 'text/html;profile=mcp-app', _meta: BOARD_APP_META })
    expect(BOARD_APP_META.ui.csp.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
    const html = boardAppHtml()
    expect(html).toContain('window.McpExtApps=')
    expect(html).toContain('new PostMessageTransport(window.parent, window.parent)')
    expect(html).toContain('app.connect(transport)')
    expect(html.match(/<\/script>/g)).toHaveLength(2)
    expect(html).toContain("'close_say'")
    expect(html).toContain('openLink')
    expect(html).not.toContain('fetch(')
    expect(readBoardResource('ui://elsewhere')).toBeNull()
  })

  it('draws every board screen the view names', () => {
    const html = boardAppHtml()
    for (const screen of ['open', 'rows', 'answers', 'decisions', 'close']) expect(html).toContain(`'${screen}'`)
  })
})
