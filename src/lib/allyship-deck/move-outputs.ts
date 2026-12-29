/**
 * What each basic move makes: the one list. The deck (move-library.ts, glossary.ts), the board's rules
 * (src/lib/board/move-rules.ts, and through it log_move, next_move and the MCP tool list) and docs/move-protocol.md read
 * this file or are tested against it. Python reads the export, schemas/moves/move-outputs.json.
 *
 * Sources, all Wendell's rulings: basic-moves-outputs-ruling-001 (Open Up makes the desired experience, Grow Up a
 * capability and never a build, Show Up is where builds happen), basic-moves-outputs-ruling-002 (receiving the charge is
 * still Open Up), farm-move-mapping-ruling-002 and -003 (the farm), plant-seed-full-cycle-ruling-001 (PLANT SEED holds all
 * five), water-is-its-own-move-ruling-001 (watering is a move of its own, outside the planting).
 *
 * `bar` is the word stored on cards and BARs. It is never renamed: change what it means here instead. Pure: no imports
 * but types, so the deck's client code can load it.
 */
import type { BasicMove, OutputBar } from './types'

export interface MoveOutput {
  /** The board's spelling of the move. */
  move: 'wakeUp' | 'openUp' | 'cleanUp' | 'growUp' | 'showUp'
  /** The deck's spelling of the move. */
  deck: BasicMove
  label: string
  /** The output BAR as the deck stores it. */
  bar: OutputBar
  /** What the move does to make it. */
  does: string
  /** What there is once the move is done. */
  makes: string
  /** The same thing on the farm, inside the move PLANT SEED. */
  farm: string
  /** The log_move fields that carry it. */
  fields: readonly string[]
  /** The glossary's definition of the output BAR. */
  definition: string
}

export const MOVE_OUTPUTS: readonly MoveOutput[] = [
  { move: 'wakeUp', deck: 'wake_up', label: 'Wake Up', bar: 'awareness',
    does: 'Find the seed and do the research.', makes: 'awareness', farm: 'A seed is in the inventory.', fields: ['cites'],
    definition: 'A clear naming of what is actually happening, before you react to it.' },
  { move: 'openUp', deck: 'open_up', label: 'Open Up', bar: 'experience',
    does: 'Receive the charge and till toward the desired experience.', makes: 'the desired experience', farm: 'The ground is tilled, in a domain and a campaign.',
    fields: ['unpacking', 'plot', 'options'],
    definition: 'The experience you want to create, found by receiving the charge that is here. Every later move works toward it.' },
  { move: 'cleanUp', deck: 'clean_up', label: 'Clean Up', bar: 'insight',
    does: 'Clear the weeds and stones.', makes: 'insight or compost', farm: 'Weeds and stones are cleared, and a weed may become compost.', fields: ['block'],
    definition: 'The move or story that was missing, now seen — a charge transformed into understanding.' },
  { move: 'growUp', deck: 'grow_up', label: 'Grow Up', bar: 'wisdom',
    does: 'Feed compost to a named Game Master face.', makes: 'a capability', farm: 'A face is fed, and it gives back a capability.', fields: ['feedings'],
    definition: "A capability you've actually developed, not just understood — who you've become." },
  { move: 'showUp', deck: 'show_up', label: 'Show Up', bar: 'artifact',
    does: 'Apply the capacity: plant, build, do and show.', makes: 'an artifact or an action', farm: 'The seed is planted.', fields: ['builds', 'shows', 'reached'],
    definition: 'The concrete thing you create or do in the world. The move, made real.' },
]

/** Stamped on a Grow Up or Show Up logged under this list. A stored move without it is read by what was asked when it was logged. */
export const MOVE_OUTPUTS_VERSION = 'move-outputs/1'

export const outputOf = (move: MoveOutput['move']): MoveOutput => MOVE_OUTPUTS.find((o) => o.move === move)!
export const deckOutputBar = (deck: BasicMove): OutputBar => MOVE_OUTPUTS.find((o) => o.deck === deck)!.bar
