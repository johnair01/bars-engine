/**
 * The Elder book quest: one link record, the offer builder and the note saver
 * (.specify/specs/elder-book-quest/plan.md Phase 1–2).
 *
 * The link record is data in the repo, so changing the Elder or the quest
 * (board positions `ebq-elder`, `ebq-quest`) is one edit (FR-012). The offer is
 * read through the same query shape the board MCP's `book_quests` tool uses
 * (`src/lib/mcp/book-quests.ts`), imported — never the board endpoint or its
 * token, and the browser never sees either (FR-004). Only an `active` quest is
 * offered; anything else offers nothing and shows no error (FR-013).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { mergeSeedMetabolization } from '@/lib/bar-seed-metabolization'
import type { PrismaClient } from '@prisma/client'
import { cardFor, type CalrunianCard } from '@/lib/book-quests/translate'

export type ElderQuestLink = { elder: string; book: string; questTitle: string; cardId: string }

/** One Elder offers one approved book quest (positions `ebq-quest`, `ebq-elder`). */
export const ELDER_QUEST_LINK: ElderQuestLink = {
  elder: 'elder-shaman',
  book: 'alter-ego-effect',
  questTitle: 'Embodiment Exercise',
  /** The Calrunian card the player reads (translation grammar, ebq-panel-look-3 A). The book's words never reach the player. */
  cardId: 'embodiment-exercise',
}

/** plantSnapshot source on the BAR the note creates, so the quest link is data, not a new table. */
export const ELDER_QUEST_SOURCE = 'elder_book_quest'

const LINES_PATH = path.join(process.cwd(), 'public', 'wa', 'heaven-sect', 'elder-lines.json')

export type ElderLines = {
  placeholder: boolean
  elder: string
  writtenAheadLine: string
  first: string[]
  return: string[]
}

/** Her lines, read from the data file beside the map at request time; no model call (FR-009). */
export function elderLines(): ElderLines | null {
  try {
    const raw = JSON.parse(readFileSync(LINES_PATH, 'utf8')) as ElderLines
    if (!raw || raw.elder !== ELDER_QUEST_LINK.elder || !Array.isArray(raw.first)) return null
    return raw
  } catch {
    return null
  }
}

type Db = PrismaClient

export type ElderOffer = {
  questId: string
  title: string
  sectLines: string[]
  writtenAheadLine: string
  /** The card: a sign and five moves, a return and a keep (translation grammar R1). Internal `source` is not sent. */
  card: Pick<CalrunianCard, 'sign' | 'moves' | 'return' | 'keep'>
  placeholderLines: boolean
}

/**
 * The offer, or null: the Elder offers nothing and the mark does not show when
 * no active quest matches (FR-013); the player sees no error.
 */
export async function buildElderOffer(
  db: Db,
  link: ElderQuestLink = ELDER_QUEST_LINK,
  at: { lines?: ElderLines | null } = {},
): Promise<ElderOffer | null> {
  const book = await db.book.findFirst({
    where: { OR: [{ id: link.book }, { slug: link.book }] },
    select: { id: true },
  })
  if (!book) return null
  // The same where the MCP tool reads with: the book's quests are CustomBar rows
  // whose completionEffects names the book (`src/lib/mcp/book-quests.ts`).
  const quest = await db.customBar.findFirst({
    where: {
      completionEffects: { contains: `"bookId":"${book.id}"` },
      status: 'active',
      title: link.questTitle,
    },
    select: { id: true, title: true, description: true, status: true },
  })
  if (!quest) return null
  const card = cardFor(link.cardId)
  if (!card) return null
  const lines = at.lines === undefined ? elderLines() : at.lines
  if (!lines) return null
  return {
    questId: quest.id,
    title: quest.title,
    sectLines: lines.first,
    writtenAheadLine: lines.writtenAheadLine,
    card: { sign: card.sign, moves: card.moves, return: card.return, keep: card.keep },
    placeholderLines: !!lines.placeholder,
  }
}

/**
 * The note becomes the player's own BAR: private, the player's text unchanged,
 * no form fields beyond the note (FR-017), linked to the quest in
 * plantSnapshot. Nation and archetype never block it (FR-019). The claim rides
 * along (FR-014): the existing player-quest shape, status `assigned`, so the
 * quest shows on the player's side of the sect quest board.
 */
export async function saveElderQuestNote(
  db: Db,
  input: { playerId: string; text: string; questId: string; title: string; elder: string },
): Promise<{ barId?: string; error?: string }> {
  const text = String(input?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 280)
  if (!text) return { error: 'Write what changed first.' }
  if (!input.questId) return { error: 'No quest to link.' }
  const takenAt = new Date().toISOString()
  const bar = await db.customBar.create({
    data: {
      creatorId: input.playerId,
      title: input.title,
      description: text,
      type: 'bar',
      reward: 0,
      visibility: 'private',
      status: 'active',
      plantSnapshot: { source: ELDER_QUEST_SOURCE, questId: input.questId, elder: input.elder, takenAt },
      seedMetabolization: mergeSeedMetabolization(null, { soilKind: 'campaign', maturity: 'captured' }),
      inputs: JSON.stringify({ source: ELDER_QUEST_SOURCE, sentence: text, ending: null, whatHappened: null }),
    },
    select: { id: true },
  })
  await db.playerQuest.upsert({
    where: { playerId_questId: { playerId: input.playerId, questId: input.questId } },
    create: { playerId: input.playerId, questId: input.questId, status: 'assigned' },
    update: {},
  })
  return { barId: bar.id }
}

/** The claim alone (FR-014): Accept records it against the signed-in player. */
export async function claimElderQuest(
  db: Db,
  input: { playerId: string; questId: string },
): Promise<void> {
  await db.playerQuest.upsert({
    where: { playerId_questId: { playerId: input.playerId, questId: input.questId } },
    create: { playerId: input.playerId, questId: input.questId, status: 'assigned' },
    update: {},
  })
}



export type ElderQuestState = {
  offer: ElderOffer | null
  accepted: boolean
  noted: boolean
  playerQuestId: string | null
  noteBarId: string | null
  characterIncomplete: boolean
  authenticated: boolean
}

/**
 * One read for the map script and the panel: the offer, whether this player has
 * accepted (the claim exists), whether a note already landed, and whether their
 * character is still half-written (FR-019's prompt line). A guest reads the
 * offer and nothing about themselves (FR-005).
 */
export async function buildElderQuestState(
  db: Db,
  who: { playerId: string } | null,
  playerRow: { nationId: string | null; archetypeId: string | null } | null,
): Promise<ElderQuestState> {
  const offer = await buildElderOffer(db, ELDER_QUEST_LINK)
  let playerQuestId: string | null = null
  let noteBarId: string | null = null
  if (who && offer) {
    const claim = await db.playerQuest.findFirst({
      where: { playerId: who.playerId, questId: offer.questId },
      select: { id: true },
    })
    playerQuestId = claim?.id ?? null
    // Notes are private BARs; the authoritative quest link lives in plantSnapshot.
    // Check even when a claim exists: saving a note creates the claim as well.
    const note = await db.customBar.findFirst({
      where: {
        creatorId: who.playerId,
        type: 'bar',
        archivedAt: null,
        AND: [
          { plantSnapshot: { path: ['source'], equals: ELDER_QUEST_SOURCE } },
          { plantSnapshot: { path: ['questId'], equals: offer.questId } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    noteBarId = note?.id ?? null
  }
  return {
    offer,
    accepted: playerQuestId !== null,
    noted: noteBarId !== null,
    playerQuestId,
    noteBarId,
    characterIncomplete: !!playerRow && (!playerRow.nationId || !playerRow.archetypeId),
    authenticated: !!who,
  }
}
