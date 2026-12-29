import { createHash } from 'node:crypto'
import type { AllyshipDomain, BasicMove, MoveCard } from '../allyship-deck/types'
import type { Dependency, Recipe, Subquest } from './types'

export const BUILDER = 'allyship-recipes/build@0.1.0'
const ORDER: BasicMove[] = ['wake_up', 'open_up', 'clean_up', 'grow_up', 'show_up']
const ABBR: Record<BasicMove, string> = { wake_up: 'WAKE', open_up: 'OPEN', clean_up: 'CLEAN', grow_up: 'GROW', show_up: 'SHOW' }
const DOM: Record<AllyshipDomain, string> = { GATHERING_RESOURCES: 'GR', RAISE_AWARENESS: 'RA', DIRECT_ACTION: 'DA', SKILLFUL_ORGANIZING: 'SO' }

export function deckSha256(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

type Deck = { version: string; cards: Array<MoveCard | { kind: 'instruction'; id: string }> }

export function moveCards(deck: Deck): MoveCard[] {
  return deck.cards.filter((c): c is MoveCard => c.kind === 'move')
}

function originSubquest(c: MoveCard): Subquest {
  return {
    key: 'origin',
    label: c.title,
    domain: c.domain,
    moveId: c.id,
    mapping: 'authored',
    basis: `Authored card ${c.id} (#${c.num}) in the deck; move, face and domain copied from the card.`,
    inputs: [
      { name: 'answer', type: 'text', required: true, private: true },
      { name: 'note_for_others', type: 'text', required: false, private: false },
    ],
    playerContext: c.campaignQuestion,
    requiredCapabilities: [...c.capabilities],
    outputs: [{ kind: c.outputBar, name: c.outputBar }],
    // Show Up is an act in the world; the other four moves leave words. Words stay drafts until the player attaches proof.
    evidenceKind: c.move === 'show_up' ? 'evidence' : 'draft',
  }
}

/** One recipe per authored move card. Descendants are PROPOSED from deck grammar, never asserted. */
export function buildAtlas(deck: Deck, sha: string): Recipe[] {
  const cards = moveCards(deck)
  const byId = new Map(cards.map((c) => [c.id, c]))
  return cards.map((c) => {
    const subquests: Subquest[] = [originSubquest(c)]
    const dependencies: Dependency[] = []
    const i = ORDER.indexOf(c.move)
    if (i < ORDER.length - 1) {
      const nextId = `${ABBR[ORDER[i + 1]]}-${DOM[c.domain]}-${c.operation.toUpperCase()}`
      const n = byId.get(nextId)
      if (n) {
        const s = originSubquest(n)
        subquests.push({ ...s, key: 'next_move', mapping: 'proposed', basis: `Proposed: the deck's five-move order puts ${n.id} after ${c.id} for the same face and domain. Held for review.` })
        dependencies.push({ from: 'next_move', to: 'origin', required: false })
      }
    } else if (c.domain !== 'GATHERING_RESOURCES' && c.capabilities.includes('participation')) {
      const g = byId.get(`SHOW-GR-${c.operation.toUpperCase()}`)
      if (g) {
        const s = originSubquest(g)
        subquests.push({ ...s, key: 'follow_gather', mapping: 'proposed', basis: `Proposed Gather Resources follow-on, offered because ${c.id} needs participation. Optional; held for review.` })
        dependencies.push({ from: 'follow_gather', to: 'origin', required: false })
      }
    }
    return {
      recipeId: `recipe:${c.id}`,
      version: '0.1.0',
      originMoveId: c.id,
      originDomain: c.domain,
      originMove: c.move,
      originOperation: c.operation,
      source: {
        cardId: c.id,
        num: c.num,
        title: c.title,
        sourceWording: { primaryQuestion: c.primaryQuestion, campaignQuestion: c.campaignQuestion, action: c.action ?? '' },
      },
      subquests,
      dependencies,
      provenance: { deckVersion: deck.version, deckSha256: sha, builder: BUILDER, synthetic: false },
      agency: { autoPost: false, autoComplete: false, playerConfirms: true },
    }
  })
}

/**
 * Synthetic qualification recipe: Say the Thing across three domains.
 * Origin card is authored; the two descendants and the follow-on are proposed for review.
 */
export function sayTheThing(deck: Deck, sha: string): Recipe {
  const cards = moveCards(deck)
  const get = (id: string) => {
    const c = cards.find((x) => x.id === id)
    if (!c) throw new Error(`card ${id} missing from deck`)
    return c
  }
  const root = get('SHOW-RA-CHALLENGER')
  const sub = (key: string, label: string, c: MoveCard, basis: string, required: boolean): Subquest => ({
    ...originSubquest(c),
    key,
    label,
    mapping: 'proposed',
    basis,
    evidenceKind: required ? 'evidence' : 'draft',
  })
  const name: Subquest = { ...originSubquest(root), key: 'name_it', label: 'Name what is happening', basis: 'Authored: "Say the Thing" (SHOW-RA-CHALLENGER) is the origin card.' }
  const contribute = sub('give_a_way_to_contribute', 'Give people a way to contribute', get('SHOW-SO-DIPLOMAT'), 'Proposed: Skillful Organizing. Candidates for review: SHOW-SO-DIPLOMAT (chosen), SHOW-SO-ARCHITECT.', true)
  const publish = sub('publish_to_facebook_and_instagram', 'Publish to Facebook and Instagram', get('SHOW-DA-CHALLENGER'), 'Proposed: Direct Action. The player posts; nothing posts automatically. Candidate for review: SHOW-DA-CHALLENGER.', true)
  publish.inputs = [
    { name: 'draft_text', type: 'text', required: true, private: false },
    { name: 'post_link', type: 'link', required: false, private: false },
  ]
  const gather = sub('gather_follow_on', 'Gather what the ask needs', get('SHOW-GR-DIPLOMAT'), 'Proposed Gather Resources follow-on. Offered only if the contribute step asks for money, time or things.', false)
  return {
    recipeId: 'synthetic:say-the-thing',
    version: '0.1.0',
    originMoveId: root.id,
    originDomain: root.domain,
    originMove: root.move,
    originOperation: root.operation,
    source: { cardId: root.id, num: root.num, title: root.title, sourceWording: { primaryQuestion: root.primaryQuestion, campaignQuestion: root.campaignQuestion, action: root.action ?? '' } },
    subquests: [name, contribute, publish, gather],
    dependencies: [
      { from: 'give_a_way_to_contribute', to: 'name_it', required: true },
      { from: 'publish_to_facebook_and_instagram', to: 'name_it', required: true },
      { from: 'publish_to_facebook_and_instagram', to: 'give_a_way_to_contribute', required: false },
      { from: 'gather_follow_on', to: 'give_a_way_to_contribute', required: false },
    ],
    provenance: { deckVersion: deck.version, deckSha256: sha, builder: BUILDER, synthetic: true },
    agency: { autoPost: false, autoComplete: false, playerConfirms: true },
  }
}
