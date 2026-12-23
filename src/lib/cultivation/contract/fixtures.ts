/**
 * The Workshop golden fixture (record shared-bar-cultivation-contract-v0-1, "Golden fixture (sanitized)").
 * Sanitized: every player line here is an agent-written stand-in, not the playtest's private answers.
 */
import type { CultivationEvent } from './index'

export const WORKSHOP_BAR_ID = 'fixture-workshop-inspiration'

/** Steps 1 to 6: plant and tend through the six questions. */
export const WORKSHOP_TENDING: CultivationEvent[] = [
  { id: 'w-plant', type: 'plant', barId: WORKSHOP_BAR_ID },
  { id: 'w-q1', type: 'tend', key: 'q1', text: 'A workshop where people make something they are proud of.' },
  { id: 'w-q2', type: 'tend', key: 'q2', elements: ['fire', 'wood'] },
  { id: 'w-q3', type: 'tend', key: 'q3', text: 'The plan is half written and the date keeps moving.' },
  { id: 'w-q4', type: 'tend', key: 'q4', elements: ['metal', 'water', 'fire'] },
  {
    id: 'w-q5',
    type: 'tend',
    key: 'q5',
    objects: {
      'dissatisfied:metal': 'Nobody signs up.',
      'dissatisfied:water': 'The workshop I care about feels far from happening.',
      'dissatisfied:fire': 'The calendar keeps getting in the way.',
      'satisfied:fire': 'The calendar, once the date is held.',
      'satisfied:wood': 'Watching something new come into being in the room.',
    },
  },
  { id: 'w-q6', type: 'tend', key: 'q6', reservations: ['not_ready', 'not_capable'] },
]

/** Steps 8 to 10: play Renew Vitality, practice it, and the player's own answer. */
export const WORKSHOP_MOVE = 'water_wood'
export const workshopRefinement = (outcome: 'shift_confirmed' | 'partial' | 'no_shift' | 'declined'): CultivationEvent[] => [
  { id: 'w-choose', type: 'choose_move', moveId: WORKSHOP_MOVE },
  { id: 'w-practice', type: 'practice', observation: 'Something new coming into being delights me.' },
  { id: 'w-confirm', type: 'confirm', outcome },
]
