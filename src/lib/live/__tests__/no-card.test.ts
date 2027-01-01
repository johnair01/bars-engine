import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { NO_CARD_SHIM } from '../no-card'
import { withShim } from '../store'

const DRAWN = '/live/no-graphics-card-001/three.js'
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/'

/** Run the script as the parser does: the observer first, then the page's import map. */
function mapOf(imports: Record<string, string>, card: boolean) {
  let seen: (l: unknown[]) => void = () => {}
  class Canvas { getContext(t: string) { return card && t === 'webgl2' ? { getExtension: () => null } : null } }
  const marks: string[] = []
  runInNewContext(NO_CARD_SHIM.replace(/<\/?script>/g, ''), {
    HTMLCanvasElement: Canvas, JSON, addEventListener: () => {},
    document: { createElement: () => new Canvas(), documentElement: { setAttribute: (k: string) => marks.push(k) } },
    MutationObserver: class { constructor(f: typeof seen) { seen = f } observe() {} disconnect() {} },
  })
  const script = { nodeName: 'SCRIPT', type: 'importmap', textContent: JSON.stringify({ imports }), parentNode: null }
  seen([{ target: { nodeName: 'HEAD', parentNode: null }, addedNodes: [script] }])
  return { imports: JSON.parse(script.textContent).imports as Record<string, string>, marked: marks.length > 0, ctx: new Canvas().getContext('webgl') }
}

describe('a live page with no graphics card', () => {
  const page = { three: CDN + 'build/three.module.js', 'three/addons/': CDN + 'examples/jsm/' }

  it('sends three.js, and the drawn look, to the one that draws on the processor', () => {
    const r = mapOf(page, false)
    expect(r.imports).toEqual({ three: DRAWN, '/live/drawn-look-001/three.js': DRAWN, 'three/addons/': CDN + 'examples/jsm/' })
    expect(r.marked).toBe(true)
  })

  it('moves an older page\'s add-ons to the same version', () => {
    const old = Object.fromEntries(Object.entries(page).map(([k, v]) => [k, v.replace('0.170.0', '0.160.0')]))
    expect(mapOf(old, false).imports['three/addons/']).toBe(CDN + 'examples/jsm/')
  })

  it('leaves the page as it was when there is a card, or no three.js', () => {
    expect(mapOf(page, true)).toMatchObject({ imports: page, marked: false })
    expect(mapOf({ lit: 'https://example.com/lit.js' }, false)).toMatchObject({ imports: { lit: 'https://example.com/lit.js' }, marked: false })
  })
})

describe('where the script goes', () => {
  it('goes first in the head', () => {
    expect(withShim('<!doctype html><html><head lang="en"><script type="importmap">{}</script>')).toMatch(/^<!doctype html><html><head lang="en"><script>.*<\/script><script type="importmap">/)
  })
  it('goes before everything when the page has a header and no head', () => {
    const html = '<!doctype html><script type=importmap>{}</script><header>Hi</header>'
    const out = withShim(html)
    expect(out.endsWith(html)).toBe(true)
    expect(out).toContain(NO_CARD_SHIM)
  })
})
