import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOOP_CAST } from '../loop-cast'
import { FIRST_HOUR_NODES } from '../first-hour'

const catalog = JSON.parse(readFileSync(join(process.cwd(), 'public/wa/woka/catalog-sect.json'), 'utf8')) as {
  textures: { id: string; name: string; kind?: string }[]
}

describe('first-hour cast comes from the sect NPC list', () => {
  it('names every speaker exactly as the catalog does, and never a playable texture', () => {
    for (const npc of Object.values(LOOP_CAST)) {
      const t = catalog.textures.find((x) => x.id === npc.id)
      expect(t, npc.id).toBeTruthy()
      expect(t!.name).toBe(npc.name)
      expect(t!.kind ?? '').toMatch(/^npc-/)
    }
  })

  it('puts a listed NPC on every loop stop that has a speaker', () => {
    const spoken = FIRST_HOUR_NODES.filter((n) => ['yun', 'elder', 'practice', 'plant', 'board'].includes(n.id))
    for (const n of spoken) expect(n.npc, n.id).toBeTruthy()
  })
})
