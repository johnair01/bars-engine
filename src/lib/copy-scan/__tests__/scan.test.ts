import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { scanText, scanPage, copyGated } from '../scan'
import { COPY_ALLOW } from '../allow'

const root = join(__dirname, '../../../..')

describe('publish-time copy gate', () => {
  it('flags the shapes copy-scan.py flags', () => {
    const bad = [
      'This is a page, and the road keeps going.',
      'You walk up the hill and you see the sect and you pick a door.',
      'Something moves.',
      "It isn't a form, you are joining the sect.",
      'We leverage the seamless tapestry of tools.',
    ]
    for (const s of bad) expect(scanText(s).length, s).toBeGreaterThan(0)
    expect(scanText('Plant the seed in the first bed by the gate.')).toEqual([])
  })

  it('agrees with the Python scanner on the same sentences', () => {
    const lines = ['This is a page, and the road keeps going.', 'Something moves.', 'Plant the seed in the first bed by the gate.',
      'You are not filling out a form. You are joining the sect.', 'The thing that blocked you is gone today.']
    const py = execFileSync('python3', ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("cs", "scripts/copy-scan.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(json.dumps([sorted({l for l, _ in m.scan_text(s, [])}) for s in json.loads(sys.argv[1])]))`, JSON.stringify(lines)], { cwd: root }).toString()
    const ts = lines.map((s) => [...new Set(scanText(s).map(([l]) => l))].sort())
    expect(ts).toEqual(JSON.parse(py))
  })

  it('reads visible text and script strings, skips hidden and style', () => {
    const page = `<!doctype html><html><head><style>.a{color:red}</style></head><body>
<p>Plant the seed in the first bed by the gate.</p>
<p hidden>Something moves in the hidden part.</p>
<script>const t = "This is a page, and the road keeps going."; const u = "./a.js";</script></body></html>`
    const hits = scanPage(page)
    expect(hits.map((h) => h.where)).toEqual(['script'])
    expect(hits[0].sentence).toContain('road keeps going')
  })

  it('gates html pages and leaves candidate/ and other files alone', () => {
    expect(copyGated('patreon/index.html')).toBe(true)
    expect(copyGated('patreon/candidate/index.html')).toBe(false)
    expect(copyGated('patreon/js/walk.js')).toBe(false)
  })

  it('keeps allow.ts in step with scripts/copy-scan.allow', () => {
    const want = readFileSync(join(root, 'scripts/copy-scan.allow'), 'utf8').split('\n')
      .filter((l) => l.trim() && !l.trimStart().startsWith('#')).map((l) => l.split('|')[0].trim().toLowerCase())
    expect(COPY_ALLOW).toEqual(want)
  })
})
