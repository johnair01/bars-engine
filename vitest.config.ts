import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitest/config'

/** The folders that hold tests. */
const ROOTS = ['src', 'tools', 'scripts', 'tests']

/**
 * Every test file that imports vitest, found by reading the files. Do not list tests here by hand: a hand-kept list made
 * branches conflict on this file, and a test left off it never ran. Other *.test.ts files run with `tsx` and node:assert.
 */
function vitestFiles(): string[] {
  return ROOTS.flatMap((root) => readdirSync(path.resolve(__dirname, root), { recursive: true, encoding: 'utf8' })
    .map((f) => path.posix.join(root, f.split(path.sep).join('/'))))
    .filter((f) => /\.test\.(tsx?|mjs|js)$/.test(f) && !f.includes('node_modules/'))
    .filter((f) => /from\s+['"]vitest['"]/.test(readFileSync(path.resolve(__dirname, f), 'utf8')))
    .sort()
}

export default defineConfig({
  test: {
    environment: 'node',
    include: vitestFiles(),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
