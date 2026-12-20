import { describe, expect, it } from 'vitest'
import { digestOf, newPlay, playRead, playSay } from '../play'
import { PLAY_CARD_URI, PLAY_RESOURCE, playCardView, playLink } from '../card'
import { playCardHtml, playPageHtml, playPageMessage, readPlayResource } from '../card-html'

describe('the BAR play card as data', () => {
  it('wraps play_read with the same text, digest, moves and the durable page link', () => {
    const a = playRead(newPlay('dinner'))
    const v = playCardView(a)
    expect(v).toMatchObject({
      kind: 'play-card', game: 'dinner', phase: 'seed', digest: digestOf(newPlay('dinner')),
      refused: null, link: 'https://bars-engine.vercel.app/board/play/dinner', text: a.text,
    })
    expect(v.moves).toEqual(a.moves)
    expect(playLink('my bar', 'https://example.test')).toBe('https://example.test/board/play/my%20bar')
  })

  it('carries a refusal and the refreshed list, so the card and the model see the same state', () => {
    const r0 = newPlay('dinner')
    const r1 = playSay(r0, '1', digestOf(r0)).next!
    const stale = playSay(r1, '1: a dinner', digestOf(r0)).answer
    const v = playCardView(stale)
    expect(v.refused).toContain('This BAR changed since you last saw it')
    expect(v.digest).toBe(digestOf(r1))
    expect(v.moves.map((m) => m.id)).toEqual(playRead(r1).moves.map((m) => m.id))
  })
})

describe('the BAR play card pages', () => {
  it('serves the MCP App page with the apps bundle and the play_say call', () => {
    expect(PLAY_RESOURCE.uri).toBe(PLAY_CARD_URI)
    const res = readPlayResource(PLAY_CARD_URI)
    expect(res?.contents[0]).toMatchObject({ uri: PLAY_CARD_URI, mimeType: 'text/html;profile=mcp-app' })
    expect(res?.contents[0].text).toContain('window.McpExtApps=')
    expect(res?.contents[0].text).toContain('play_say')
    expect(res?.contents[0].text.match(/<\/script>/g)).toHaveLength(2)
    expect(readPlayResource('ui://elsewhere')).toBeNull()
    expect(playCardHtml()).toContain('Open this card on the board')
  })

  it('draws the durable page with the exact text, the moves and no secret', () => {
    const a = playRead(newPlay('dinner'))
    const html = playPageHtml(playCardView(a))
    expect(html).toContain('Plant this BAR')
    expect(html).toContain('/board/play/')
    expect(html).toContain('Send this answer')
    expect(html).toContain('"dinner"') // embedded JSON carries the game
    expect(html).not.toContain('Bearer')
    expect(html).not.toContain('COUNCIL_MENU_TOKEN')
    expect(playPageMessage('Not a BAR name', 'bad')).toContain('Not a BAR name')
  })
})
