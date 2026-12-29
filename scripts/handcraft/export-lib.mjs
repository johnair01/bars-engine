// Headless Chromium for export-hands.mjs. Playwright is expected at PLAYWRIGHT_DIR (default /opt/node-tools/node_modules/playwright)
// and three@0.170.0 at THREE_DIR (default /tmp/mirror/node_modules/three); the live pages import three from jsdelivr, which the
// route below answers from disk.
const pw = await import((process.env.PLAYWRIGHT_DIR || '/opt/node-tools/node_modules/playwright') + '/index.js')
const chromium = (pw.default || pw).chromium
export async function open(url, { w = 900, h = 700 } = {}) {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gl-errors'] })
  const pg = await b.newPage({ viewport: { width: w, height: h } })
  const three = process.env.THREE_DIR || '/tmp/mirror/node_modules/three'
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', (r) => r.fulfill({ path: three + '/' + r.request().url().replace('https://cdn.jsdelivr.net/npm/three@0.170.0/', ''), contentType: 'text/javascript' }))
  pg.on('pageerror', (e) => console.log('PAGEERR', e.message))
  pg.on('console', (m) => { const t = m.text(); if (!/GL Driver|GPU stall|WebGL/.test(t)) console.log('c:', t.slice(0, 200)) })
  await pg.goto(url)
  return { b, pg }
}
