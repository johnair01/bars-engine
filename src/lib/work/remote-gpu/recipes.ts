import type { Recipe } from './types'

// Default deny: only a recipe named here can run. No network, no caller argv, no caller env, no persistent volume.
// Digests below are placeholders for the mock qualification; a live recipe needs a real pinned image (spec, live gate G4).
export const RECIPES: Record<string, Recipe> = {
  'mock-pose-extract-v1': {
    id: 'mock-pose-extract-v1',
    title: 'Mock pose extraction (zero cost)',
    image: 'registry.invalid/mock-pose-extract@sha256:' + '0'.repeat(64),
    argv: ['python3', '/opt/recipe/extract.py', '--in', '/in/source.bin', '--out', '/out/pose.json'],
    inputs: ['source.bin'],
    outputs: [{ name: 'pose.json', maxBytes: 1_000_000 }],
    maxRuntimeSec: 1800,
    gpus: ['mock-rtx-4090'],
  },
}
