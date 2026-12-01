/**
 * The Shaman Elder's book quest: the offer, Accept, and the note that becomes a BAR.
 * Spec: .specify/specs/elder-book-quest/spec.md (FR-004, FR-008 to FR-019).
 *
 * One link record (link.json) maps an Elder to a book and quest title; lines.json holds her scripted lines.
 * No model call at request time. The quest is read through the same book reads the board MCP uses.
 */
import { db } from '@/lib/db'
import link from './link.json'
import { cardFor, type KeepSlot } from '@/lib/book-quests/translate'

export type ElderOffer = {
  questId: string
  title: string
  /** The Calrunian sign, the card's name for the quest (translation grammar slot 1). */
  sign: string
  /** Her call before Accept (slot 2), the act after Accept (slot 3), her return lines (slot 4). */
  sectLines: string[]
  act: string
  returnLines: string[]
  keep: KeepSlot
  bookWords: string
}

export type ElderQuestState = {
  elder: string
  offer: ElderOffer | null
  accepted: boolean
  /** The player's saved note BAR id, once written. */
  noteBarId: string | null
  /** The achievement named on the card, once the note is kept. */
  achievement: string | null
}

type LinkRecord = { bookId: string; questTitle: string; questIdHint: string; cardId: string }
const links = link.elders as Record<string, LinkRecord>

export function knownElder(elder: unknown): elder is string {
  return typeof elder === 'string' && Object.prototype.hasOwnProperty.call(links, elder)
}

/** The active quest for an Elder, or null: only an approved (`active`) quest is ever offered (FR-013). */
export async function findElderQuest(elder: string) {
  const rec = links[elder]
  if (!rec) return null
  const book = await db.book.findFirst({
    where: { OR: [{ id: rec.bookId }, { slug: rec.bookId }] },
    select: { id: true },
  })
  if (!book) return null
  const marker = `"bookId":"${book.id}"`
  const select = { id: true, title: true, description: true, status: true }
  // The id first; if it is gone or archived, fall back to the title (FR-012).
  const byId = await db.customBar.findFirst({
    where: { id: rec.questIdHint, status: 'active', completionEffects: { contains: marker } },
    select,
  })
  if (byId) return byId
  return db.customBar.findFirst({
    where: { title: rec.questTitle, status: 'active', completionEffects: { contains: marker } },
    select,
  })
}

export async function getElderState(elder: string, playerId: string | null): Promise<ElderQuestState> {
  const quest = await findElderQuest(elder)
  const card = cardFor(links[elder]?.cardId ?? '')
  const offer: ElderOffer | null =
    quest && card
      ? {
          questId: quest.id,
          title: quest.title,
          sign: card.sign,
          sectLines: card.call,
          act: card.act,
          returnLines: card.return,
          keep: card.keep,
          bookWords: quest.description,
        }
      : null
  if (!offer || !playerId) return { elder, offer, accepted: false, noteBarId: null, achievement: null }
  const claim = await db.playerQuest.findUnique({
    where: { playerId_questId: { playerId, questId: offer.questId } },
    select: { id: true, inputs: true },
  })
  let noteBarId: string | null = null
  if (claim?.inputs) {
    try {
      const parsed = JSON.parse(claim.inputs) as { noteBarId?: unknown }
      if (typeof parsed.noteBarId === 'string') noteBarId = parsed.noteBarId
    } catch {
      /* inputs is free text for other quests */
    }
  }
  return { elder, offer, accepted: !!claim, noteBarId, achievement: noteBarId ? offer.keep.achievement : null }
}

/** Accept records the claim for the player with the existing PlayerQuest row. Idempotent. */
export async function acceptElderQuest(elder: string, playerId: string) {
  const quest = await findElderQuest(elder)
  if (!quest) return { error: 'no_offer' as const }
  await db.playerQuest.upsert({
    where: { playerId_questId: { playerId, questId: quest.id } },
    create: { playerId, questId: quest.id, status: 'assigned' },
    update: {},
  })
  return { ok: true as const, questId: quest.id }
}

export const NOTE_MAX = 4000

/**
 * Save the player's own words as a private BAR linked to the quest (FR-017).
 * The create-BAR action refuses a player with no nation or archetype; FR-019 lets a map signup keep the BAR,
 * so a note tied to a quest is written here without that check. The text is stored unchanged.
 */
export async function saveElderNote(elder: string, playerId: string, text: unknown) {
  const body = typeof text === 'string' ? text : ''
  if (!body.trim()) return { error: 'empty' as const }
  if (body.length > NOTE_MAX) return { error: 'too_long' as const }
  const quest = await findElderQuest(elder)
  if (!quest) return { error: 'no_offer' as const }
  const claim = await db.playerQuest.findUnique({
    where: { playerId_questId: { playerId, questId: quest.id } },
    select: { id: true },
  })
  if (!claim) return { error: 'not_accepted' as const } // FR-018: no note before Accept
  const card = cardFor(links[elder]?.cardId ?? '')
  const bar = await db.customBar.create({
    data: {
      creatorId: playerId,
      title: card?.keep.barTitle ?? quest.title,
      description: body,
      type: 'vibe',
      visibility: 'private',
      moveType: 'wakeUp',
      parentId: quest.id,
      completionEffects: JSON.stringify({ source: 'elder-book-quest', elder, questId: quest.id }),
    },
    select: { id: true },
  })
  await db.playerQuest.update({
    where: { id: claim.id },
    data: { inputs: JSON.stringify({ noteBarId: bar.id, achievement: card?.keep.achievement ?? null }) },
  })
  return { ok: true as const, barId: bar.id }
}

/** True when a player still lacks nation or archetype: the panel then shows the finish-your-character line. */
export async function needsCharacter(playerId: string) {
  const p = await db.player.findUnique({ where: { id: playerId }, select: { nationId: true, archetypeId: true } })
  return !!p && (!p.nationId || !p.archetypeId)
}
