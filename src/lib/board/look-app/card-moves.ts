/**
 * The card moves: every button a Council Board card can show, as data (Wendell on card-logic-seals-q-1, 2026-12-23:
 * "Different buttons per kind. We need to be able to steer to specific lanes and campaigns of steering matters. Also as
 * our vocabulary of moves increases we should be able to serve those moves"; and "these moves need to just be
 * translations of the 5 basic moves with well types objects").
 *
 * The list and the front sets come from the council record card-moves-1_2026-12-23, counted over 1035 of his notes. It
 * is a position read from his notes, not his ruling. `notes` is how many of them asked for that move.
 *
 * To add a move, add its model to backend/app/contracts/card_moves.py (what it asks, as typed choices) and one entry to
 * CARD_MOVES. It shows behind "More moves" on every card at once. To put it on the front of a kind, name its id in
 * FRONT. No page code changes.
 */
export const BASIC_MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
export type BasicMove = (typeof BASIC_MOVES)[number]

/** What a card asks of him. A board row's own `kind` names its collection, so a row names this one `cardKind`. */
export const CARD_KINDS = ['judge', 'decide', 'tell', 'do'] as const
export type CardKind = (typeof CARD_KINDS)[number]

export interface CardMove {
  id: string
  /** The basic move it translates. An exit has none. */
  move: BasicMove | null
  label: string
  /** The typed object the basic move acts on. */
  object: string
  /** The field of the move's record that the object fills (src/lib/allyship-deck/move-outputs.ts). A Grow Up makes a
   * capability and a build is a Show Up (record basic-moves-outputs-ruling-001), so the buttons that ask for one say so. */
  field: 'cites' | 'unpacking' | 'block' | 'feedings' | 'builds' | 'shows' | null
  notes: number
}

export const CARD_MOVES: readonly CardMove[] = [
  { id: 'research', move: 'wakeUp', label: 'Research it first', object: 'outside practice or references', field: 'cites', notes: 58 },
  { id: 'check-ours', move: 'wakeUp', label: 'Check what we already have', object: 'our record, repos and approved work', field: 'cites', notes: 28 },
  { id: 'explain', move: 'wakeUp', label: 'Explain it plainly', object: 'a word or claim on this card', field: 'cites', notes: 50 },
  { id: 'purpose', move: 'wakeUp', label: 'Say what it is for', object: 'the player, goal or loop it serves', field: 'cites', notes: 16 },
  { id: 'why-failed', move: 'wakeUp', label: 'Find out why this failed', object: 'a miss, traced to its cause', field: 'cites', notes: 7 },
  { id: 'other-ways', move: 'openUp', label: 'Show me other ways', object: 'more directions for this work', field: 'unpacking', notes: 40 },
  { id: 'unpack', move: 'openUp', label: 'Unpack it with me', object: 'an intake, one question at a time', field: 'unpacking', notes: 14 },
  { id: 'faces', move: 'openUp', label: 'Ask the six faces', object: 'a council reading', field: 'unpacking', notes: 8 },
  { id: 'person', move: 'openUp', label: 'Ask a person', object: 'a named person or role', field: 'unpacking', notes: 1 },
  { id: 'fix', move: 'cleanUp', label: 'Fix this', object: 'a named defect, at a named spot', field: 'block', notes: 157 },
  { id: 'cant-see', move: 'cleanUp', label: 'I can’t see it', object: 'the picture, link or preview on this card', field: 'block', notes: 70 },
  { id: 'use-approved', move: 'cleanUp', label: 'Use the approved one', object: 'an old asset, replaced everywhere', field: 'block', notes: 42 },
  { id: 'wrong-place', move: 'cleanUp', label: 'Wrong place', object: 'this card, sent to the right pane', field: 'block', notes: 15 },
  { id: 'words', move: 'cleanUp', label: 'Fix the words', object: 'the voice of a named line', field: 'block', notes: 13 },
  { id: 'blocked', move: 'cleanUp', label: 'I’m blocked', object: 'the step that stopped me', field: 'block', notes: 7 },
  { id: 'add-design', move: 'growUp', label: 'Add this to the design', object: 'a design truth, as one sentence', field: 'feedings', notes: 308 },
  { id: 'make-rule', move: 'growUp', label: 'Make it a rule', object: 'so the same miss stops coming back', field: 'feedings', notes: 16 },
  { id: 'walk-me', move: 'growUp', label: 'Walk me through it', object: 'steps I can copy and paste', field: 'feedings', notes: 6 },
  { id: 'yes', move: 'showUp', label: 'Yes, ship it', object: 'as shown', field: 'shows', notes: 52 },
  { id: 'yes-change', move: 'showUp', label: 'Yes, with this change', object: 'as shown, plus one change', field: 'shows', notes: 47 },
  { id: 'done', move: 'showUp', label: 'Done, here is what happened', object: 'a fact or an act only you have', field: 'shows', notes: 44 },
  { id: 'small-first', move: 'showUp', label: 'Build a small one I can play', object: 'a slice or demo before the whole', field: 'shows', notes: 14 },
  { id: 'build-tool', move: 'showUp', label: 'Build the tool for this', object: 'a tool or pipeline', field: 'builds', notes: 38 },
  { id: 'seed-campaign', move: 'showUp', label: 'Seed a campaign', object: 'a new campaign for this work', field: 'builds', notes: 1 },
  { id: 'hand-off', move: 'showUp', label: 'Hand it to an agent', object: 'who does it', field: 'shows', notes: 9 },
  { id: 'when', move: 'showUp', label: 'By this date or budget', object: 'a date, cadence or limit', field: 'shows', notes: 7 },
]

/** The two ways to leave a card, outside the five moves. Neither makes work. */
export const EXITS: readonly CardMove[] = [
  { id: 'compost', move: null, label: 'Compost it', object: 'dead work, keeping what is useful', field: null, notes: 20 },
  { id: 'not-now', move: null, label: 'Not now', object: 'parked, not dead', field: null, notes: 10 },
]

/** The buttons on the front of each kind, in order. Every other move sits behind "More moves". */
export const FRONT: Record<CardKind, readonly string[]> = {
  judge: ['fix', 'yes-change', 'cant-see', 'use-approved', 'research'],
  decide: ['add-design', 'explain', 'research', 'yes', 'other-ways'],
  do: ['done', 'yes', 'fix', 'blocked'],
  tell: ['done', 'person'],
}

export const cardMove = (id: unknown): CardMove | undefined =>
  CARD_MOVES.find((m) => m.id === id) ?? EXITS.find((m) => m.id === id)

/** The kind a row names, else a look is judged and any other question is decided. Tell and do must be named. */
export function cardKindOf(named: unknown, isLook: boolean): CardKind {
  return (CARD_KINDS as readonly unknown[]).includes(named) ? named as CardKind : isLook ? 'judge' : 'decide'
}

export function movesFor(kind: CardKind, can: (id: string) => boolean = () => true): { front: CardMove[]; more: CardMove[] } {
  const moves = CARD_MOVES.filter((m) => can(m.id))
  const front = FRONT[kind].map((id) => moves.find((m) => m.id === id)).filter((m): m is CardMove => !!m)
  return { front, more: moves.filter((m) => !front.includes(m)) }
}

/** A campaign name as a ticket keeps it: one line of plain words. */
export const cleanCampaign = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '')
