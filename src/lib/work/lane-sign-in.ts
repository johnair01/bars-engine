import type { Lane } from './lanes'
import type { TicketDraft } from './ticket'

/**
 * The lanes whose card carries a board sign-in command, so the lane access card can send it as a work ticket.
 * This lane (Freemilk) and the two OAuth connector lanes sign in as the steward player, so they have no command.
 */
export const SIGN_IN_LANES: readonly Lane[] = ['claude', 'freebuff', 'deepai', 'zo', 'calrunian']

/** The goal every sent ticket names. */
export const SIGN_IN_GOAL = 'Sign in through the board as test-admin'

/** The shared access receipt the sent ticket names as its source, and the card guide that explains it. */
export const SIGN_IN_RECEIPT = 'council/research/living-engine-kaggle-shared-access-receipt-001.md'
export const SIGN_IN_GUIDE = 'docs/lane-access-card/GUIDE.md'

const NAMES: Record<string, string> = {
  claude: 'Claude worker',
  freebuff: 'Freebuff',
  deepai: 'DeepAI',
  zo: 'Zo',
  calrunian: 'Calrunian',
}

/**
 * The ticket the lane access card sends for one lane (item: send the card's sign-in as a lane ticket).
 * One per lane: the key names only the lane, so a second press returns the ticket already in the queue.
 * It runs nothing and holds no token: the lane's own claim picks the ticket up, and its brief names the goal,
 * the shared access receipt and the card guide, and the exact sign-in command the steward runs in their browser.
 */
export function ticketFromLaneSignIn(lane: Lane, now = new Date()): TicketDraft {
  const name = NAMES[lane] ?? lane
  const title = `${name}: sign in through the board as test-admin`
  const brief = `The lane access card sent the ${name} lane's board sign-in as one work ticket in its queue.\n\n`
    + `Goal: ${SIGN_IN_GOAL}.\n\n`
    + `Read the shared access receipt (${SIGN_IN_RECEIPT}) and the lane access card guide (${SIGN_IN_GUIDE}). `
    + `Run scripts/board/board_oauth.py signin --lane ${lane} in the steward's browser. `
    + `Nothing runs from the card, and no token is shown or stored.`
  return {
    sourceKey: `council/lane-access-card/${lane}@sign-in`,
    title,
    brief,
    basis: {
      rows: [], answer: 'lane-sign-in', label: SIGN_IN_GOAL, steer: '', savedAt: now.toISOString(),
      goal: SIGN_IN_GOAL, card: 'lane-access-card', lane,
      files: [SIGN_IN_RECEIPT, SIGN_IN_GUIDE],
      receipt: 'living-engine-kaggle-shared-access-receipt-001',
    },
    lanes: [lane],
    explicitLanes: true,
  }
}
