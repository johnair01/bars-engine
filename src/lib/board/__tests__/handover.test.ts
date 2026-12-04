import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { HANDOVER, readHandover } from '../handover'

const CONFIG = readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8')

describe('the handover notes', () => {
  it('reads the session note the repo carries, with the hash of its bytes', async () => {
    const note = await readHandover()
    expect(note, `${HANDOVER} is not in the repo, so /board/handover has nothing to show`).not.toBeNull()
    expect(note!.path).toBe(HANDOVER)
    expect(note!.title).toMatch(/handover/i)
    expect(note!.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(note!.size).toBe(Buffer.byteLength(note!.text, 'utf8'))
    expect(note!.size).toBeGreaterThan(1000)
  })

  it('is traced into the page, so the deployment carries it and not only the repo', () => {
    // The module names the path, so the build cannot trace the file on its own: without the include the page reads
    // nothing in production and answers "not in this deployment", which is the failure this test catches.
    expect(CONFIG).toContain('"/board/handover"')
    expect(CONFIG).toContain(`./${HANDOVER}`)
  })
})
