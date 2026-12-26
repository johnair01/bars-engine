import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import config from '../../../vitest.config'

/**
 * The guard that keeps a vitest suite from silently not running.
 *
 * `vitest.config.ts` builds its `include` list by finding the test files that import vitest, because this repo names two
 * harnesses the same: some `*.test.ts` files are vitest suites, and about 200 others are `tsx` + `node:assert` scripts
 * that vitest cannot run. This test finds the suites under `src` its own way and asserts the config picked up each one,
 * so a change to the config cannot drop suites without a failure here.
 */

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'src')

/** A file is a vitest suite if it imports from the vitest package. */
const IMPORTS_VITEST = /(?:import|require)\b[^\n]*['"]vitest['"]/

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.next' && entry.name !== '.git') walk(full, out)
    } else if (/\.test\.tsx?$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function vitestSuitesUnderSrc(): string[] {
  return walk(SRC)
    .filter((file) => IMPORTS_VITEST.test(readFileSync(file, 'utf-8')))
    .map((file) => path.relative(ROOT, file))
    .sort()
}

describe('vitest include registration', () => {
  it('includes every vitest suite under src, and none of the node:assert scripts', () => {
    const included = (config.test?.include ?? []).filter((file) => file.startsWith('src/'))
    expect(included).toEqual(vitestSuitesUnderSrc())
  })

  it('finds itself, proving the detector actually matches vitest suites', () => {
    // A regression guard on the guard: if the detector stopped matching, this
    // list would be empty and the test above would pass vacuously.
    expect(vitestSuitesUnderSrc()).toContain('src/lib/__tests__/vitest-include-registration.test.ts')
  })
})
