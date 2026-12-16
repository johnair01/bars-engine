import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fileBackend, localFileBackend } from '../content-store'

const dirs: string[] = []
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'bars-store-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('local file content store', () => {
  it('writes and reads back bytes and type, and answers null for a missing key', async () => {
    const b = fileBackend(tmp())
    await b.write('live/manifest.json', new TextEncoder().encode('{"a":1}'), 'application/json')
    const got = await b.read('live/manifest.json')
    expect(got?.type).toBe('application/json')
    expect(await new Response(got!.body).text()).toBe('{"a":1}')
    expect(await b.read('sha/none')).toBeNull()
  })

  it('refuses a key that climbs out of the store', async () => {
    const b = fileBackend(tmp())
    await expect(b.write('../escape', new Uint8Array([1]), 'text/plain')).rejects.toThrow()
    expect(await b.read('../escape')).toBeNull()
  })

  it('is offered only to a dev server with no remote database and outside Vercel', () => {
    const dev = { NODE_ENV: 'development', BOARD_LOCAL_STORE_DIR: tmp() }
    expect(localFileBackend(dev)?.name).toBe('local-file')
    expect(localFileBackend({ ...dev, DATABASE_URL: 'postgresql://u:p@localhost:5432/x' })?.name).toBe('local-file')
    expect(localFileBackend({ ...dev, NODE_ENV: 'production' })).toBeNull()
    expect(localFileBackend({ ...dev, NODE_ENV: 'test' })).toBeNull()
    expect(localFileBackend({ ...dev, DATABASE_URL: 'postgresql://u:p@db.example.com:5432/x' })).toBeNull()
    expect(localFileBackend({ ...dev, VERCEL: '1' })).toBeNull()
    expect(localFileBackend({ ...dev, VERCEL_ENV: 'preview' })).toBeNull()
  })
})
