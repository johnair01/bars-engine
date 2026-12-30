/* Cold-walk regression check for the live Patreon demo (board ticket cmxrzfe02081pkv9noklo6se6).

   What it proves, and nothing more: a stranger on a 390x664 phone who presses Start, makes a character and walks
   into the village is still greeted by the name they typed, and the satchel still says which body they picked.
   That path crosses four hand-offs that have no repo test, because the demo pages live in the live store, not in
   this repo: the door posts {name, body} to the wrapper, the wrapper builds the village's __INIT, the village reads
   it, and the satchel prints it; then the player moves to the Seed Carrier and the "Talk to Seed carrier" prompt
   shows. Any one of them dropping the name or body fails this check. It does not prove
   that the quests, planting or Chapter 1 work; those have their own checks or no check (tickets on the board).

   Run:    npm run check:patreon-demo-walk            (about 40 s, needs Playwright and chromium)
   Proof:  npm run check:patreon-demo-walk -- --selftest   (breaks the name on purpose; passes only if the check fails)
   Env:    PATREON_DEMO_URL  page to walk (default https://bars-engine.vercel.app/live/patreon-demo/index.html)
           LD_LIBRARY_PATH   where chromium finds its libraries, if it cannot

   Exit codes: 0 passed, 1 failed (the page loaded and the name or body is missing, or the walk could not finish),
   2 skipped (no Playwright, no chromium, or the live store did not answer; says why). */
import { createRequire } from 'node:module'
import path from 'node:path'

const URL_DEFAULT = 'https://bars-engine.vercel.app/live/patreon-demo/index.html'
const URL = process.env.PATREON_DEMO_URL || URL_DEFAULT
const SELFTEST = process.argv.includes('--selftest')
const NAME = 'Zephyrine'
const BODY_INDEX = 2 // door bodies: 0 tripo-female, 1 tripo-warrior, 2 sect-man-a
const BODY_LABEL = 'Sect cultivator, man' // label the door prints for body index 2 and the satchel repeats

const skip = why => { console.log(`SKIP check-patreon-demo-walk: ${why}`); process.exit(2) }
const fail = why => { console.error(`FAIL check-patreon-demo-walk: ${why}`); process.exit(1) }

const require = createRequire(import.meta.url)
let chromium
for (const from of [() => require('playwright'), () => createRequire('/')('playwright'), () => createRequire(path.join(process.env.HOME || '/', 'pw', 'x.js'))('playwright')]) {
  try { ({ chromium } = from()); break } catch {}
}
if (!chromium) skip('Playwright is not installed here; `npm i -D playwright && npx playwright install chromium` installs it')

let browser
try {
  browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
} catch (e) { skip(`chromium did not launch (${String(e.message).split('\n')[0]})`) }

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()

  if (SELFTEST) {
    /* Drop the typed name between the wrapper and the village, the regression this check exists to catch. */
    await page.route('**/live/patreon-demo/index.html*', async route => {
      const res = await route.fetch()
      const html = (await res.text()).replace('js({name:st.name,body:st.body})', "js({name:'',body:st.body})")
      await route.fulfill({ response: res, body: html })
    })
  }

  let res
  try { res = await page.goto(URL, { waitUntil: 'load', timeout: 30000 }) }
  catch (e) { skip(`the live store did not answer (${String(e.message).split('\n')[0]})`) }
  if (!res || res.status() >= 500 || res.status() === 0) skip(`the live store answered ${res ? res.status() : 'nothing'}`)
  if (res.status() !== 200) fail(`the demo page answered ${res.status()}, not 200`)

  const step = async (what, fn) => { try { await fn() } catch (e) { fail(`could not ${what}: ${String(e.message).split('\n')[0]}`) } }
  await step('press Start', () => page.click('#start', { timeout: 15000 }))
  const door = page.frameLocator('#frames iframe[data-k=door]')
  /* Start opens the character screen itself: nothing may ask for a payment claim on the way (Wendell, 2026-12-25). */
  await step(`pick body ${BODY_INDEX}`, () => door.locator('#bodies button').nth(BODY_INDEX).click({ timeout: 30000 }))
  await step('type a name', () => door.locator('#nm').fill(NAME, { timeout: 15000 }))
  await step('press Walk into the village', () => door.locator('#go').click({ timeout: 15000 }))
  await step('reach the village frame', () => page.waitForSelector('#frames iframe[data-k=village].show', { timeout: 30000 }))

  /* The village is a sandboxed srcdoc frame, so the page cannot read it; ask each child frame instead. Wait until
     one reports its scene ready (window.__ready) and has the satchel button, which is when the satchel is wired. */
  const findVillage = async () => {
    for (const f of page.frames()) {
      if (f === page.mainFrame()) continue
      try { if (await f.evaluate(() => !!window.__ready && !!document.getElementById('cv-sat'))) return f } catch {}
    }
    return null
  }
  let target = null
  for (let i = 0; i < 90 && !target; i++) { target = await findVillage(); if (!target) await page.waitForTimeout(1000) }
  if (!target) fail('the village never became ready with a satchel button (#cv-sat) within 90 s')

  /* Open the satchel. A sheet already open (Draw a BAR) or a first tap that only dismisses a hint can swallow a tap,
     so tap up to four times and stop when the satchel sheet shows. A satchel that never opens is a failure. */
  let text = ''
  for (let i = 0; i < 4; i++) {
    await target.evaluate(() => { const c = document.querySelector('[aria-label=Close]'); if (c && c.getBoundingClientRect().width) c.click() })
    await page.waitForTimeout(500)
    await target.locator('#cv-sat').click({ force: true, timeout: 15000 })
    await page.waitForTimeout(1500)
    text = await target.evaluate(() => document.body.innerText)
    if (text.includes('Your satchel')) break
  }
  if (!text.includes('Your satchel')) fail('the satchel button did not open the satchel sheet after four taps')
  const walking = text.includes(`Walking as ${NAME} · ${BODY_LABEL}`)
  const problems = []
  if (!walking) problems.push(`the satchel does not say "Walking as ${NAME} · ${BODY_LABEL}"`)

  if (SELFTEST) {
    if (problems.length) { console.log(`PASS selftest: with the name dropped on purpose the check fails as it should (${problems.join('; ')})`); process.exit(0) }
    fail('selftest: the name was dropped on purpose and the check still passed, so it proves nothing')
  }
  if (problems.length) { console.error(JSON.stringify(text.slice(0, 500))); fail(problems.join("; ")) }

  /* Reach the Seed Carrier. The village has no headless walk, and a drag on the stick fails once a sheet is open
     (record ch1-stranger-walk), so use the village's own test hook: window.__avatar is the player's Object3D, and
     moving it next to the Seed Carrier (defs entry "seed", x 8, z 5.5) is what walking there does. Close any sheet
     first, then wait for the prompt "Talk to Seed carrier". The village loaded by now, so a missing prompt fails. */
  for (let i = 0; i < 3; i++) {
    await target.evaluate(() => { const c = document.querySelector('[aria-label=Close]'); if (c && c.getBoundingClientRect().width) c.click() })
    await page.waitForTimeout(400)
  }
  const hasAvatar = await target.evaluate(() => !!(window.__avatar && window.__avatar.position))
  if (!hasAvatar) fail('the village no longer exposes window.__avatar, so the walk to the Seed Carrier has no hook')
  await target.evaluate(() => window.__avatar.position.set(8, 0, 6.8))
  let prompt = false
  for (let i = 0; i < 10 && !prompt; i++) {
    await page.waitForTimeout(1000)
    prompt = await target.evaluate(() => document.body.innerText.includes('Talk to Seed carrier'))
  }
  if (!prompt) fail('the player stood beside the Seed Carrier for 10 s and the prompt "Talk to Seed carrier" never appeared')
  console.log(`PASS check-patreon-demo-walk: ${URL} at 390x664 satchel showed "Walking as ${NAME} · ${BODY_LABEL}" and the Seed Carrier prompt "Talk to Seed carrier" appeared`)
} finally {
  await browser.close()
}
