// Exact feeling vocabulary for Cultivation Cardcraft 001 (store record cultivation-cardcraft-art-direction-001).
// Every word is an alias the contract already holds (src/lib/cultivation/contract/bar-cultivation.json, elements[].
// satisfied/dissatisfied.aliases); a test pins them there. Where the contract holds two grammatical forms of one word
// (anxiety / anxious) the noun form is shown once. The player's exact pick is kept; the element is derived from it for
// the move resolver, so two feelings of one element (anxiety and overwhelmed) never collapse into one.
// The per-element asks are the contract's ask_dissatisfied / ask_satisfied, which the contract marks agent-draft:
// they are not Wendell's words and a surface may replace them.

export const ELEMENTS = Object.freeze(['wood', 'fire', 'earth', 'metal', 'water'])
export const GLYPH = Object.freeze({ wood: '木', fire: '火', earth: '土', metal: '金', water: '水' })

export const FAMILY = Object.freeze({
  wood: { channel: 'Joy', satisfied: 'Bliss', dissatisfied: 'Craving', object: 'what delights you',
    askDis: 'What do you want that is not here yet?', askSat: 'What would delight you about it?' },
  fire: { channel: 'Anger', satisfied: 'Triumph', dissatisfied: 'Frustration', object: 'what stands in the way',
    askDis: 'What is in the way?', askSat: 'What obstacle would you have moved?' },
  earth: { channel: 'Neutrality', satisfied: 'Peace', dissatisfied: 'Apathy', object: 'what you hold at a distance',
    askDis: 'What have you stopped feeling anything about?', askSat: 'What could you hold without gripping?' },
  metal: { channel: 'Fear', satisfied: 'Excitement', dissatisfied: 'Anxiety', object: 'the threat you see',
    askDis: 'What feels like a threat?', askSat: 'What risk would feel like an opening?' },
  water: { channel: 'Sadness', satisfied: 'Poignance', dissatisfied: 'Despair', object: 'what you care about',
    askDis: 'What do you care about that feels far away?', askSat: 'What would it mean to you if it came close?' },
})

// Contract aliases shown as chips, first word = the element's canonical name.
const WORDS = {
  satisfied: {
    wood: ['bliss', 'delighted', 'energized', 'free'],
    fire: ['triumph', 'proud'],
    earth: ['peace', 'fulfilled'],
    metal: ['excitement', 'wonder', 'relieved'],
    water: ['poignance'],
  },
  dissatisfied: {
    wood: ['craving', 'mania', 'restlessness'],
    fire: ['frustration', 'stuck', 'hatred'],
    earth: ['apathy', 'boredom', 'numb', 'empty'],
    metal: ['anxiety', 'worry', 'panic', 'scared', 'overwhelmed'],
    water: ['despair', 'depression', 'disappointed', 'isolated'],
  },
}

const cap = (w) => w[0].toUpperCase() + w.slice(1)

/** Every feeling a player can pick: { id: 'fire:stuck', word, label, element, state }. */
export const FEELINGS = Object.freeze(
  ['satisfied', 'dissatisfied'].flatMap((state) =>
    ELEMENTS.flatMap((element) => WORDS[state][element].map((word) => Object.freeze({ id: `${element}:${word}`, word, label: cap(word), element, state })))),
)
const BY_ID = Object.fromEntries(FEELINGS.map((f) => [`${f.state}|${f.id}`, f]))

export const feelingsFor = (state, element) => FEELINGS.filter((f) => f.state === state && f.element === element)

// Older saves (store v1) hold bare element ids; the v1 card showed the five broad channel names, with Wonder for
// metal's satisfaction. Those labels are kept as the player saw them, marked as an older save, never re-guessed.
const V1_LABEL = {
  satisfied: { wood: 'Bliss', fire: 'Triumph', earth: 'Peace', metal: 'Wonder', water: 'Poignance' },
  dissatisfied: { wood: 'Joy', fire: 'Anger', earth: 'Neutrality', metal: 'Fear', water: 'Sadness' },
}

/** Resolve a pick (a feeling id, or a v1 bare element) in a state. Null when it is not a feeling of that state. */
export function feelingOf(pick, state) {
  if (ELEMENTS.includes(pick)) return { id: pick, word: null, label: V1_LABEL[state][pick], element: pick, state, legacy: true }
  return BY_ID[`${state}|${pick}`] || null
}

/** The elements a list of picks stands on, in pick order, without repeats. */
export function elementsOf(picks, state) {
  const out = []
  for (const p of picks || []) { const f = feelingOf(p, state); if (f && !out.includes(f.element)) out.push(f.element) }
  return out
}
