/**
 * The dungeon's one source of truth for its chambers, in the manner of First Hearth's `layout()`
 * (`public/foundry/first-hearth/hearth.js:124`): a pure function of authored data and the run's inputs.
 * One input changes one chamber (spec FR8, LD-007 Development Can Become Spatially Legible). The change records fiction
 * progress only.
 */
import type { Chamber, DungeonFixture, RunInputs } from './types'

export function layout(fixture: DungeonFixture, inputs: RunInputs): Chamber[] {
  return fixture.path.map((c) =>
    c.id === 'gate' && inputs.gateOpen
      ? { id: c.id, monster: c.monster, door: 'open', beyond: 'garden' }
      : { id: c.id, monster: c.monster, door: 'shut', beyond: 'wall' },
  )
}
