/**
 * Open Up inherits six-question unpacking at the basic-move level.
 * One definition serves all 24 Open Up cards (6 operations x 4 domains); no card duplicates the questions.
 * Each card keeps its own title, primaryQuestion, campaignQuestion and remediation as its distinctive practice.
 *
 * Q1..Q6 follow UNPACKING_QUESTIONS in src/lib/quest-grammar/unpacking-constants.ts (the single source for the
 * six semantics). Q5 asks for the conditions under which the satisfied feeling would arrive, not whether a result is
 * technically acceptable. Q6 offers the six self-sabotaging beliefs (SHADOW_VOICE_OPTIONS).
 */
import { SHADOW_VOICE_OPTIONS } from '@/lib/quest-grammar/unpacking-constants'
import { getMoveCardById } from './assemble'
import type { AllyshipDomain, MoveCard, Operation, Subject } from './types'

export type OpenUpConsultMode = 'quick' | 'deep'
export type AnswerSpeaker = 'player_fiction' | 'author_disclosure'

export interface OpenUpUnpackingQuestion {
  key: 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'q6'
  semantic: string
  prompt: string
  options?: readonly string[]
}

export const OPEN_UP_UNPACKING_QUESTIONS: readonly OpenUpUnpackingQuestion[] = [
  { key: 'q1', semantic: 'Desired creation', prompt: 'What do you want to create?' },
  { key: 'q2', semantic: 'Satisfied emotion', prompt: 'How will you feel when you have created it?' },
  { key: 'q3', semantic: 'Current state', prompt: "What is life like right now?" },
  { key: 'q4', semantic: 'Current feeling', prompt: 'How does it feel to live here?' },
  { key: 'q5', semantic: 'Conditions for the satisfied feeling', prompt: 'What would have to be true for you to feel the way you hoped to feel once you have created it?' },
  { key: 'q6', semantic: 'Self-sabotaging beliefs', prompt: 'Which of these beliefs speaks up when you imagine creating it?', options: SHADOW_VOICE_OPTIONS },
]

export const OPEN_UP_ALL_OPERATIONS: readonly Operation[] = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage']
export const OPEN_UP_ALL_DOMAINS: readonly AllyshipDomain[] = ['GATHERING_RESOURCES', 'RAISE_AWARENESS', 'DIRECT_ACTION', 'SKILLFUL_ORGANIZING']

export interface OpenUpPractice {
  cardId: string
  inheritedFrom: 'basic-move:open_up'
  mode: OpenUpConsultMode
  /** The card's own practice, preserved. */
  distinctive: { title: string; primaryQuestion: string; campaignQuestion: string; remediation: string }
  /** The question that frames the unpacking: primary for self, campaign for other/collective. */
  framingQuestion: string
  questions: readonly OpenUpUnpackingQuestion[]
  /** Quick asks Q1 to Q4 plus the card question; deep asks all six. */
  askKeys: readonly OpenUpUnpackingQuestion['key'][]
  outputBar: 'experience'
}

export function resolveOpenUpPractice(cardId: string, mode: OpenUpConsultMode, subject?: Subject): OpenUpPractice {
  const card = getMoveCardById(cardId)
  if (!card || card.move !== 'open_up') throw new Error(`Open Up practice: ${cardId} is not an Open Up card`)
  const s = subject ?? card.defaultSubject
  return {
    cardId: card.id,
    inheritedFrom: 'basic-move:open_up',
    mode,
    distinctive: { title: card.title, primaryQuestion: card.primaryQuestion, campaignQuestion: card.campaignQuestion, remediation: card.remediation },
    framingQuestion: s === 'self' ? card.primaryQuestion : card.campaignQuestion,
    questions: OPEN_UP_UNPACKING_QUESTIONS,
    askKeys: mode === 'quick' ? ['q1', 'q2', 'q3', 'q4'] : ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'],
    outputBar: 'experience',
  }
}

export interface UnpackingAnswer {
  key: OpenUpUnpackingQuestion['key']
  text: string
  speaker: AnswerSpeaker
  /** Who spoke: a character name for player_fiction, the author for author_disclosure. */
  speakerName: string
}

export interface ExperienceBarDraft {
  kind: 'experience'
  cardId: string
  mode: OpenUpConsultMode
  answers: UnpackingAnswer[]
  /** Counts of each speaker kind, so fiction is never read as disclosure. */
  provenance: Record<AnswerSpeaker, number>
  /** Always false here: this draft mints nothing and claims no satisfaction. */
  minted: false
  satisfactionClaimed: false
}

export function buildExperienceBarDraft(cardId: string, mode: OpenUpConsultMode, answers: UnpackingAnswer[]): ExperienceBarDraft {
  const practice = resolveOpenUpPractice(cardId, mode)
  for (const key of practice.askKeys) {
    const a = answers.find((x) => x.key === key)
    if (!a || !a.text.trim()) throw new Error(`Experience BAR draft: ${key} unanswered; nothing is filled in on the player's behalf`)
    if (!a.speakerName.trim()) throw new Error(`Add the character's name before checking the draft.`)
  }
  const provenance: Record<AnswerSpeaker, number> = { player_fiction: 0, author_disclosure: 0 }
  for (const a of answers) provenance[a.speaker] += 1
  return { kind: 'experience', cardId, mode, answers, provenance, minted: false, satisfactionClaimed: false }
}
export type { MoveCard }
