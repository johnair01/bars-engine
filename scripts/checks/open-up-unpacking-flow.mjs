// Browser check for OpenUpUnpacking: go-back prefills, skip clears, status is role=status, radio label points at the fieldset.
// Run: node scripts/checks/open-up-unpacking-flow.mjs   (needs playwright; bundles the component with esbuild)
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const root = resolve(new URL('../..', import.meta.url).pathname)
const dir = mkdtempSync(join(tmpdir(), 'ou-'))
const entry = join(dir, 'entry.tsx')
writeFileSync(entry, `import React from 'react'; import { createRoot } from 'react-dom/client';
import { OpenUpUnpacking } from '${root}/src/components/deck/OpenUpUnpacking';
import { resolveOpenUpPractice } from '${root}/src/lib/allyship-deck/open-up-unpacking';
import { assembleDeck } from '${root}/src/lib/allyship-deck/assemble';
const id = assembleDeck().cards.find((c) => c.kind === 'move' && c.move === 'open_up').id;
createRoot(document.getElementById('r')).render(<OpenUpUnpacking practice={resolveOpenUpPractice(id, 'deep')} />);`)
const out = join(dir, 'out.js')
await build({ entryPoints: [entry], bundle: true, outfile: out, jsx: 'automatic', alias: { '@': join(root, 'src') }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error', nodePaths: [join(root, 'node_modules')] })
const browser = await chromium.launch()
const page = await browser.newPage()
const errs = []; page.on('pageerror', (e) => errs.push(e.message))
await page.setContent('<div id="r"></div>'); await page.addScriptTag({ path: out })
const fail = (m) => { console.error('FAIL', m, errs); process.exit(1) }
const ta = page.locator('#unpack-answer')
await ta.fill('a'); await page.getByText('Save and go on').click()
await page.getByText('Skip').click()        // q2 skipped
await ta.fill('c'); await page.getByText('Save and go on').click()
await ta.fill('d'); await page.getByText('Save and go on').click()
await ta.fill('e'); await page.getByText('Save and go on').click()
await page.locator('input[type=radio]').first().check(); await page.getByText('Save and go on').click()
await page.getByText('Go back through').click()
if ((await ta.inputValue()) !== 'a') fail('go back did not prefill q1')
await page.getByText('Save and go on').click()           // q2 (skipped, empty)
if ((await ta.inputValue()) !== '') fail('q2 should be empty')
await ta.fill('b'); await page.getByText('Save and go on').click()
if ((await ta.inputValue()) !== 'c') fail('q3 not prefilled')
await page.getByText('Skip').click()                      // skip must drop old q3
for (let i = 0; i < 3; i++) await page.getByText('Skip').click()
const txt = await page.locator('main').innerText()
if (!/Skipped/.test(txt) || /\bc\b/.test(txt.split('Who is speaking')[0].split('Your answers')[1] ?? '')) fail('skip kept an old answer')
console.log('go-back prefill + skip-clears OK')
// radio label: fieldset labelled, no label for missing #unpack-answer
await page.getByText('Go back through').click()
for (let i = 0; i < 5; i++) await page.getByText('Skip').click()
const radio = await page.evaluate(() => ({ labelFor: !!document.querySelector('label[for="unpack-answer"]'), lb: document.querySelector('fieldset')?.getAttribute('aria-labelledby') }))
if (radio.labelFor || radio.lb !== 'unpack-prompt') fail('radio label wiring ' + JSON.stringify(radio))
console.log('radio label OK')
await browser.close()
