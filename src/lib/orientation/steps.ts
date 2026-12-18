/**
 * The orientation: one list of steps every door reads (NPG-4, .specify/specs/new-player-graph/spec.md).
 *
 * A new player meets the same acts whether they arrive through the 2D world, a chat thread, or an MCP
 * call. This list is the shared order. `move` names the basic move the step practices, and is null for
 * steps that are not themselves a move. `check` is only a name: the checks that answer it are NPG-6's.
 */
export type BasicMove = 'wakeUp' | 'openUp' | 'cleanUp' | 'growUp' | 'showUp'

export type OrientationStepId =
  | 'wake-up'
  | 'open-up'
  | 'clean-up'
  | 'grow-up'
  | 'show-up'
  | 'first-bar'
  | 'own-quest'
  | 'own-campaign'
  | 'walk-the-game'

export type OrientationStep = {
  id: OrientationStepId
  title: string
  /** The basic move this step practices, or null when the step is an artifact rather than a move. */
  move: BasicMove | null
  /** The name of the check that answers it (NPG-6 implements the checks). */
  check: string
}

export const ORIENTATION_STEPS: OrientationStep[] = [
  { id: 'wake-up', title: 'Play Wake Up', move: 'wakeUp', check: 'wake-up-by-player' },
  { id: 'open-up', title: 'Play Open Up', move: 'openUp', check: 'open-up-by-player' },
  { id: 'clean-up', title: 'Play Clean Up', move: 'cleanUp', check: 'clean-up-by-player' },
  { id: 'grow-up', title: 'Play Grow Up', move: 'growUp', check: 'grow-up-by-player' },
  { id: 'show-up', title: 'Play Show Up', move: 'showUp', check: 'show-up-by-player' },
  { id: 'first-bar', title: 'Keep your first BAR', move: null, check: 'bar-by-player' },
  { id: 'own-quest', title: 'Take your own quest', move: null, check: 'quest-by-player' },
  { id: 'own-campaign', title: 'Start your own campaign', move: null, check: 'campaign-by-player' },
  { id: 'walk-the-game', title: 'Walk the game', move: null, check: 'game-walked' },
]

