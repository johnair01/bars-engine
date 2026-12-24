#!/usr/bin/env tsx
/**
 * Registry check
 *
 * public/registry.json is generated, not committed: `npm run build` runs `npm run build:registry` before `next build`,
 * and scripts/local/dev.sh runs it before `next dev`. (It used to be committed and compared here; because it records
 * each route's line number, nearly every pull request that touched a route then conflicted with main on that file.)
 *
 * This check builds the registry in memory and fails when it cannot be built or finds no routes, so a broken
 * generator is still caught by `npm run check` before a build. Nothing is written.
 *
 * Usage:
 *   npm run check:registry
 */
import { buildRegistry } from './build-registry'

async function main() {
  const registry = await buildRegistry()
  if (!registry.routes.length) {
    console.error('registry check: no routes were found in src; the generator or the route annotations are broken.')
    process.exit(1)
  }
  console.log(`registry builds: ${registry.routes.length} routes.`)
}

main().catch((error) => {
  console.error('registry check error:', error)
  process.exit(1)
})
