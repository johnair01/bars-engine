/**
 * @file Concept-art routing: a ticket that needs a picture drawn goes to a lane that has an image model, and the build
 * waits on the approved picture (Wendell, 2026-12-07: "Claude lane doesn't have an image model so any ticket that needs
 * concept art like environments and character can't START there and would need to get decomposed to at least 2
 * tickets"; 2026-12-10: "Make sure we're pulling our references from our character bible before generating new things";
 * 2026-12-12: "What do we need to automate those threads that need concept art? To lanes that have an image model.").
 *
 * The pieces, each small and testable on its own:
 *  - a capability tag, `basis.needs: ['image']`, that says what a lane must hold to START the ticket;
 *  - `needsImage`, which reads the tag first and, for tickets filed before the tag existed, the title's own words;
 *  - `splitForConcept`, which turns one such ticket into a concept ticket (image lane) and a build ticket (held, blocked
 *    on the concept ticket's pictures);
 *  - `conceptGate`, which refuses to ready or claim a build ticket whose concept has no picture on it;
 *  - `releaseDependents`, which writes the finished concept's picture ids onto the builds waiting on it.
 *
 * What is not here: any image model. The lane that has one (chatgpt, a ChatGPT conversation) draws; this file only makes
 * sure the right ticket reaches it and that nothing downstream starts without its picture. Tripo Studio has no
 * text-to-image (council memory concept-art-lane, 2026-12-07), so it is never an image lane, only a later step.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { CHATGPT_LANE } from './lanes'

type Db = PrismaClient | Prisma.TransactionClient

/** Lanes whose environment holds an image model. Free ChatGPT today; add a lane here when another gets one. */
export const IMAGE_LANES: readonly string[] = [CHATGPT_LANE]
/** The capability a ticket can need before a lane may start it. */
export const NEEDS_IMAGE = 'image'

export const isImageLane = (lane: string) => IMAGE_LANES.includes(lane)

/**
 * Lanes whose environment holds an audio model (music, voice). Empty today: the Claude lane has only ffmpeg, and the one
 * candidate, Higgsfield's generate_audio inside a Claude session, is not yet confirmed on the worker routine
 * (ticket cmxkru8yb03d72oehnnyf7ntn). Add a lane here and audio tickets route to it exactly as image tickets do; until
 * then a ticket that needs audio rests held with the reason, instead of bouncing three times in a lane that cannot make it.
 */
export const AUDIO_LANES: readonly string[] = []
export const NEEDS_AUDIO = 'audio'
export const isAudioLane = (lane: string) => AUDIO_LANES.includes(lane)
const MAKES_AUDIO = /\b(music|voice-?over|narration|soundtrack|text-to-speech|tts|sound effects?|foley|jingle)\b/i
const AUDIO_FOLLOWS = /\b(after|from|with|into|against|using|wire|put|play|hook)\b[^.]{0,30}\b(music|voice-?over|narration|soundtrack)\b/i
/** Does the work make sound? The tag decides when present; otherwise the title's own words, not a build that plays existing sound. */
export function needsAudio(title: string, basis: unknown = null): boolean {
  const b = (basis ?? {}) as { needs?: unknown }
  if (Array.isArray(b.needs)) return needsOf(basis).includes(NEEDS_AUDIO)
  return MAKES_AUDIO.test(title) && !AUDIO_FOLLOWS.test(title)
}
export const NO_AUDIO_LANE = 'needs-audio: no lane has an audio model yet (AUDIO_LANES in src/lib/work/concept-art.ts is empty). Name one, or file the connector step for Wendell.'

/** The need of a ticket that must run on a disposable local PostgreSQL. Which lanes hold it is proved, never listed here. */
export const NEEDS_LOCAL_PG = 'local-postgres-build'
const OBLIGATION_BLOCK = /^```qualification[ \t]*\r?\n([\s\S]*?)^```/m
/**
 * The qualification obligation a ticket carries: `basis.qualification`, or a ```qualification block of JSON in its brief,
 * so a session with no database can file one through post_ticket. Unread text comes back as it is and is refused later.
 */
export function obligationOf(basis: unknown, brief = ''): unknown {
  const kept = (basis as { qualification?: unknown } | null | undefined)?.qualification
  if (kept !== undefined && kept !== null) return kept
  const block = brief.match(OBLIGATION_BLOCK)?.[1]
  if (block === undefined) return null
  try { return JSON.parse(block) } catch { return block }
}
/** Does this ticket need a proven local PostgreSQL? The tag says so, and so does an obligation. Plain words never do. */
export const needsLocalPg = (basis: unknown, brief = '') => needsOf(basis).includes(NEEDS_LOCAL_PG) || obligationOf(basis, brief) !== null

/** Phrases that name a drawing as the work. A build that merely follows a concept ("to the approved concept") is not one. */
const DRAWS = /\b(concept[- ]art|concept (?:sheets?|frames?|images?|pass|round)|key art|style frames?|vibe frames?|character sheets?|model sheets?|turnarounds?|mood ?boards?)\b/i
const TITLE_DRAWS = /^\s*concept\s*:|\bdraw\b[^.]{0,60}\b(art bible|concept|sheet)\b/i
/** The build side: concept art that already exists, or work that follows it. */
const FOLLOWS = /\b(after|from|with|to|against|per|using|match(?:es)?|follow(?:s|ing)?)\s+(the\s+)?(approved\s+|accepted\s+|finished\s+|red-flower\s+)?(concept|key art|sheets?)\b|\bbring back\b|\bapproved concept\b/i

/** The needs a ticket's basis names, cleaned. */
export function needsOf(basis: unknown): string[] {
  const n = (basis as { needs?: unknown } | null | undefined)?.needs
  return Array.isArray(n) ? n.filter((x): x is string => typeof x === 'string') : []
}

/** What the concept ticket carries once a lane has drawn it: the picture ids, as the build reads them. */
export interface ConceptOutcome { ticket: string; pictures: string[]; at: string; summary?: string }

/** The concept a build ticket is waiting on, or null when it names none. */
export function conceptOf(basis: unknown): { blockedOn: string[]; required: boolean; outcome: ConceptOutcome | null } {
  const b = (basis ?? {}) as { conceptRequired?: unknown; blockedOn?: unknown; concept?: unknown }
  const blockedOn = Array.isArray(b.blockedOn) ? b.blockedOn.filter((x): x is string => typeof x === 'string') : []
  const c = b.concept as ConceptOutcome | undefined
  return { blockedOn, required: b.conceptRequired === true, outcome: c && Array.isArray(c.pictures) ? c : null }
}

/**
 * Does this ticket need a lane that can draw? The tag decides when it is there (`needs` listing 'image' says yes; an
 * explicit `needs: []` says no, which is how a poster overrides the title reader). Otherwise the title's own words: a
 * drawing named as the work, and not a build that follows an existing concept.
 */
export function needsImage(title: string, brief = '', basis: unknown = null): boolean {
  const b = (basis ?? {}) as { needs?: unknown; conceptRequired?: unknown }
  if (b.conceptRequired === true) return false // the build half of a split: its picture is the other ticket's job
  if (Array.isArray(b.needs)) return needsOf(basis).includes(NEEDS_IMAGE)
  if (FOLLOWS.test(title)) return false
  if (DRAWS.test(title) || TITLE_DRAWS.test(title)) return true
  // The brief alone only counts when it states the missing picture outright.
  return /\bneeds? (an? )?image model\b|\bno image model\b|\bconcept art (is )?(missing|needed|required)\b/i.test(brief)
}

/** Why a build ticket may not be readied or claimed yet, or null when it may. */
export function conceptGate(basis: unknown): string | null {
  const c = conceptOf(basis)
  if (!c.required) return null
  if (c.outcome && c.outcome.pictures.length) return null
  return `This build waits on concept art: ticket ${c.blockedOn.join(', ') || '(unnamed)'} in an image lane must finish `
    + 'with picture ids first. Nothing starts from words in place of a picture.'
}

/** The brief an image lane works from. It points at the Art Bible first; it generates only what is missing. */
export function conceptBrief(title: string, brief: string, buildId: string): string {
  return [
    `Concept art for the ticket "${title}" (build ticket ${buildId} waits on it).`,
    '',
    'This ticket is for a lane with an image model. A Claude lane cannot start it, and nothing may stand in for the pictures: no text spec, no Art Bible stand-in.',
    '',
    'Steps (Wendell, 2026-12-10: pull references from the character bible before generating new things):',
    '1. Pull references first: list_pictures, resolve_reference, search_research, list_research_references, canon_lookup. Name the hole: what the record does not already draw.',
    '2. Draw only what is missing, with the Bible pictures attached as references. One round of four to six frames.',
    '3. Store every frame you keep with put_picture, and compare each side by side to its reference before you finish.',
    '4. Finish with chatgpt_complete and evidence.pictures set to the stored picture ids (and a summary naming the hole you filled). A completion with no picture is refused.',
    '5. Post a look (show_look/ask_look) with the frames if the build needs his approval; the build is released by that approval or by the council, never by this ticket alone.',
    '',
    'The work the build will do, for context only:',
    brief.slice(0, 6000),
  ].join('\n')
}

/** What a split made. */
export interface Split { concept: { id: string; lane: string }; build: { id: string; state: string } }

/**
 * Split a ticket that needs a picture into the two it always was: a concept ticket in an image lane, and the build,
 * held and blocked on the concept's pictures. The original ticket stays the build, so its id, brief and history carry on;
 * the concept ticket's source key is derived from it, so a second split of the same ticket is a no-op. `lit` names the
 * image lanes whose lamp is on; with none lit the concept ticket is still made (held) so the need is on record.
 */
export async function splitForConcept(db: Db, ticketId: string, opts: { by: string; litImageLanes?: string[]; now?: Date; gate?: 'look' | 'auto' } = { by: 'split' }):
  Promise<{ ok: true; split: Split; already: boolean } | { ok: false; status: number; error: string }> {
  const t = await db.workTicket.findUnique({ where: { id: ticketId } })
  if (!t) return { ok: false, status: 404, error: 'No such ticket' }
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const existing = await db.workTicket.findUnique({ where: { sourceKey: `concept/${t.id}` } })
  if (existing) return { ok: true, already: true, split: { concept: { id: existing.id, lane: existing.lane }, build: { id: t.id, state: t.state } } }
  if (t.state !== 'ready' && t.state !== 'held')
    return { ok: false, status: 409, error: `The ticket is ${t.state}; only a ready or held ticket can be split` }
  const now = opts.now ?? new Date()
  const lane = (opts.litImageLanes ?? [...IMAGE_LANES])[0] ?? IMAGE_LANES[0]
  const concept = await db.workTicket.create({ data: {
    sourceKey: `concept/${t.id}`, title: `Concept art: ${t.title}`.slice(0, 200), brief: conceptBrief(t.title, t.brief, t.id),
    basis: { rows: [], answer: '', label: 'concept split', steer: '', savedAt: now.toISOString(), basis: 'split',
      needs: [NEEDS_IMAGE], unblocks: [t.id], splitFrom: t.id, ...(basis.contract ? { contract: basis.contract } : {}) } as Prisma.InputJsonValue,
    lanes: [lane], lane } })
  const build = await db.workTicket.update({ where: { id: t.id }, data: {
    state: 'held', claimedBy: null, leaseUntil: null,
    result: `waiting-on-concept: ${concept.id} (${lane} lane) must finish with picture ids before this build starts.`,
    basis: { ...basis, needs: [], conceptRequired: true, blockedOn: [concept.id], gate: opts.gate ?? 'look',
      split: { at: now.toISOString(), by: opts.by, concept: concept.id } } as Prisma.InputJsonValue } })
  return { ok: true, already: false, split: { concept: { id: concept.id, lane: concept.lane }, build: { id: build.id, state: build.state } } }
}

/**
 * A concept ticket finished with pictures: write them onto every build waiting on it. A build with a look gate
 * (`basis.gate === 'look'`, the default: his rule is that the build waits on the APPROVED image) stays held and says it is ready for his
 * approval; a build split with `gate: 'auto'` is readied the moment its concepts are drawn, so the automation reaches the Claude lane.
 */
export async function releaseDependents(db: Db, conceptId: string, pictures: string[], summary: string | undefined, now = new Date()):
  Promise<{ id: string; released: boolean }[]> {
  const concept = await db.workTicket.findUnique({ where: { id: conceptId } })
  const unblocks = (concept?.basis as { unblocks?: unknown } | null | undefined)?.unblocks
  if (!Array.isArray(unblocks)) return []
  const out: { id: string; released: boolean }[] = []
  for (const id of unblocks.filter((x): x is string => typeof x === 'string')) {
    const b = await db.workTicket.findUnique({ where: { id } })
    if (!b || b.state === 'done') continue
    const basis = (b.basis ?? {}) as Record<string, unknown>
    const outcome: ConceptOutcome = { ticket: conceptId, pictures, at: now.toISOString(), ...(summary ? { summary: summary.slice(0, 600) } : {}) }
    const waiting = conceptOf(basis).blockedOn.filter(x => x !== conceptId)
    const open = waiting.length ? await db.workTicket.count({ where: { id: { in: waiting }, state: { not: 'done' } } }) : 0
    const approve = basis.gate === 'look'
    const release = open === 0 && !approve
    const wasHeld = b.state === 'held'
    await db.workTicket.update({ where: { id }, data: {
      basis: { ...basis, concept: outcome } as unknown as Prisma.InputJsonValue,
      ...(release && wasHeld ? { state: 'ready', attempts: 0,
        result: `concept-ready: ${pictures.length} picture(s) from ${conceptId}` } : {}),
      ...(!release && wasHeld ? { result: `concept-drawn: ${pictures.length} picture(s) from ${conceptId}; ${approve ? 'waiting on his approval (unhold)' : 'waiting on other concepts'}.` } : {}),
    } })
    out.push({ id, released: release && wasHeld })
  }
  return out
}
