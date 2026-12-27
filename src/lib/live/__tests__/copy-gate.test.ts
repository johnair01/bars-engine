import { describe, it, expect } from 'vitest'
import { copyGate, copyHits } from '../copy-gate'

describe('copyGate', () => {
  it('refuses a page with a trailing and', () => {
    const html = '<html><body><p>You pick a seed, and then you plant it in the bed.</p></body></html>'
    const out = copyGate([{ path: 'g/index.html', text: html }])
    expect(out).toContain('g/index.html')
    expect(out).toContain('trailing and')
  })
  it('reads prose strings inside a script', () => {
    const hits = copyHits('g/game.js', "const a = 'This is not a test, it is a walk through the village.'")
    expect(hits.length).toBeGreaterThan(0)
  })
  it('passes a clean page', () => {
    const html = '<body><p>Plant the pepper seed in bed three. Water it at dusk.</p></body>'
    expect(copyGate([{ path: 'g/index.html', text: html }])).toBeNull()
  })
  it('does not read candidate pages, css or json', () => {
    const bad = '<p>You pick a seed, and then you plant it in the bed.</p>'
    expect(copyGate([{ path: 'g/candidate/index.html', text: bad }, { path: 'g/data.json', text: bad }])).toBeNull()
  })
})
