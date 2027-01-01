import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import config from '../../../next.config'

// Batch 17 sent /lobby, /world and /profile to /commons/play, which has no page, so every old link ended on a 404.
it('sends every in-app redirect to a page or route that exists', async () => {
  const app = join(process.cwd(), 'src/app')
  const serves = (path: string) => ['page.tsx', 'route.ts', 'page.ts', 'route.tsx'].some((f) => existsSync(join(app, path, f)))
  const missing = (await config.redirects!())
    .map((r) => r.destination.split(/[?#]/)[0])
    .filter((d) => d.startsWith('/') && !d.includes(':') && !serves(d))
  expect([...new Set(missing)]).toEqual([])
})
