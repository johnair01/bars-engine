/**
 * Compiled inheritance requirements: Cut & Crux strategic action 2 ("compile inherited knowledge into executable
 * constraints", record mcp-deterministic-remediation-cut-crux-001). This is data, read by inheritance-gate.ts. It adds no
 * scheduler, store or dispatcher: sources pin into the existing manifest format (manifest.ts, body-utf8-v1), components
 * bind to the existing live store and the asset-foundry registry (uaf:<id>@<sha>), and evidence pictures are put_picture
 * hashes.
 *
 * Each requirement was compiled from a Council record named in `sources`. The negative specimen that made each one
 * mandatory is commons-wendell-gm-interview-specimen-001-author-failure (Wendell, 2026-12-15), failures 1 to 7.
 * A requirement says what is machine-checked (`bind`, `runtime`, `produced`) and what only the author can judge
 * (`authorJudges`); the gate never claims the second.
 */

export type BindRule =
  /** A served component the produced artifact must load: a live path prefix (`live/<game>/`) or an asset id (`uaf:<id>`). */
  | {
      kind: 'component'
      anyOf: string[]
      /**
       * For an asset binding (uaf:<id>@<sha>): a clip name the bound revision's GLB must carry, matched case-insensitively
       * as a substring of its glTF animation names. The gate reads the names from the served bytes, never from the claim.
       */
      clip?: string
    }
  /** The produced artifact must carry the canonical six unpacking questions verbatim (UNPACKING_QUESTIONS), not a rewrite. */
  | { kind: 'canonical-unpacking' }

export type RuntimeKind =
  /** Browser screenshots of the served page, taken before any author look. */
  | 'browser-preflight'
  /** At least two distinct frames of the figure taken apart in time: a static T-pose yields identical frames. */
  | 'motion-frames'

export type Requirement = {
  id: string
  /** The failure this requirement prevents, in plain words, shown in every refusal. */
  why: string
  /** records/<id> refs pinned by body digest when the requirement is compiled. Author rulings included. */
  sources: string[]
  bind?: BindRule
  runtime?: RuntimeKind[]
  /** A record the manufacturing must produce before publication (not inherit). */
  produced?: 'art-direction' | 'exhibit-game'
  /**
   * A design contract (backend/app/contracts) the artifact must declare and a box conformance receipt must clear: the
   * conformance tier. The contract's shape is read from the generated JSON Schema; the receipt is the signed
   * conformance.json that scripts/box/conformance.py writes (src/lib/board/conformance.ts verifies it).
   */
  conformance?: { entityKind: 'character' | 'environment' | 'ui-surface' }
  /** What only Wendell's look can judge; carried to the qualification tier, never passed by the gate. */
  authorJudges?: string
  /** The legal move, said as an instruction to the receiving agent. */
  fix: string
}

export type Profile = {
  id: string
  /**
   * Selectors this profile answers. The artifact type decides; campaign, goal, quest and move only narrow (a profile that
   * lists one of them matches only when the selector agrees or is absent). A goal alone never pins: one goal serves
   * infrastructure tickets too, and this ticket would have gated itself.
   */
  match: { artifactType: string[]; campaign?: string[]; goal?: string[]; quest?: string[]; move?: string[] }
  /** Live games whose canonical publication and author looks this profile governs. */
  games: RegExp
  requirements: Requirement[]
}

const GM_FAIL = 'records/commons-wendell-gm-interview-specimen-001-author-failure'
/** The wake-up record that set the design contracts' scope and rules (sections 2 to 6). */
const CONTRACTS = 'records/pydantic-design-contracts-wake-001'

/**
 * Player and orientation encounters: any registered motion passes gm-motion. Their pins (the Chapter 1 stranger run, for
 * one) carry no Game Master figure of Wendell's, so his figure cannot be required of them.
 */
const PLAYER_ENCOUNTER: Profile = {
  id: 'player-encounter-v1',
  match: { artifactType: ['player-encounter', 'orientation-encounter'] },
  games: /^(commons-orientation|orientation-encounter)[a-z0-9._-]*$/,
  requirements: [
    {
      id: 'unpacking-canonical',
      why: 'The encounter reinvented the unpacking flow instead of the canonical one (author failure 1).',
      sources: ['records/unpacking-resolution-002-ontology-coverage-proof-plan', 'records/wendell-gm-encounter-001-author-ruling', GM_FAIL],
      bind: { kind: 'canonical-unpacking' },
      fix: 'Carry the six canonical unpacking questions (src/lib/quest-grammar/unpacking-constants.ts UNPACKING_QUESTIONS) verbatim in the published files, aimed at a Patreon goal or a personal goal.',
    },
    {
      id: 'character-3d',
      why: 'Character choice showed only 2D bodies; the 3D creator was not inherited (author failure 2).',
      sources: ['records/character-studio-006e-receipt'],
      bind: { kind: 'component', anyOf: ['live/character-studio-006e/', 'live/sect-courts/foundry/characters/', 'uaf:char-', 'uaf:glb-'] },
      runtime: ['browser-preflight'],
      fix: 'Load the Character Studio 006E creator or a registered character GLB from the published page, and bind it by its live sha or uaf ref.',
    },
    {
      id: 'gm-motion',
      why: 'The Game Master stood in a T-pose (author failure 3).',
      sources: ['records/calrunian-interaction-gallery-008-author-qualification', 'records/wendell-gm-encounter-001-author-ruling'],
      bind: { kind: 'component', anyOf: ['uaf:anim-', 'live/calrunian-interaction-gallery-008/', 'live/sect-courts/sect/cult/'] },
      runtime: ['motion-frames'],
      fix: 'Bind a registered animation (for example uaf:anim-ual) or the qualified Interaction Gallery 008 motion, and store two browser frames of the moving figure.',
    },
    {
      id: 'hidden-archetype',
      why: 'The player was shown archetype choices that meant nothing to anyone (author failure 4).',
      sources: ['records/commons-hidden-archetype-interview-author-ruling-001'],
      authorJudges: 'No player-facing archetype choice: archetypes stay backstage routing.',
      fix: 'Route from the interview; never show archetype names as choices.',
    },
    {
      id: 'immersive-ui-art-direction',
      why: 'The encounter used dashboard cards, with no art direction brief or visual research (author failures 5 and 6).',
      sources: [GM_FAIL],
      produced: 'art-direction',
      authorJudges: 'Immersive interface, not cards or a dashboard.',
      fix: 'File an art direction record that cites council/aesthetic-contract.md and at least one visual precedent, before publishing.',
    },
    {
      id: 'browser-preflight',
      why: 'Author qualification was requested without any browser test (author failure 7).',
      sources: [GM_FAIL],
      runtime: ['browser-preflight'],
      fix: 'Open the published page in a browser, store the screenshots with put_picture, and name their hashes.',
    },
  ],
}

/**
 * Wendell's GM encounters: the same requirements, but gm-motion binds his own figure at a revision with a talking clip
 * (thread brief 2026-12-20: "a GM-encounter submission must bind the uaf:wendell-gm-character revision that carries a
 * talking clip"). Pins resolve requirements from their artifact type, so a player-encounter pin keeps the rule above.
 */
const GM_TALKING_MOTION: Requirement = {
  id: 'gm-motion',
  why: 'The Game Master stood in a T-pose (author failure 3), and a stock mannequin talking in his place still passed (record mcp-inheritance-gate-artifact-bar-001, blocker 3).',
  sources: ['records/calrunian-interaction-gallery-008-author-qualification', 'records/wendell-gm-encounter-001-author-ruling', GM_FAIL],
  // Wendell's own figure, at a registered revision whose GLB carries a talking clip. Revision 2
  // (uaf:wendell-gm-character@34c664e5…, 2026-12-20) is the first: Idle_Talking_Loop baked onto his 78 bones.
  bind: { kind: 'component', anyOf: ['uaf:wendell-gm-character@'], clip: 'talk' },
  runtime: ['motion-frames'],
  fix: 'Bind uaf:wendell-gm-character at a revision that carries a talking clip (Idle_Talking_Loop), load it from the published page, and store two distinct browser frames of his figure mid-talk.',
}

/** An interface inherits the UI Bible and his own picks from Sheet 003, not only the note on how contracts work. */
const UI_BIBLE: Requirement = {
  id: 'ui-bible',
  why: 'Interfaces kept being styled from nothing and corrected afterwards (Wendell, 2026-12-25: "Every game interface fails if it doesn\'t cite the UI bible in its components").',
  sources: ['records/global-user-ui-bible-v0-1', 'records/global-user-ui-bible-sheet-003-author-harvest-001',
    'records/global-user-ui-bible-living-grammar-010-mobile-author-refine-001'],
  authorJudges: 'Whether it reads as one family with his Sheet 003 picks. A citation proves the rule was read, not that it was met.',
  fix: 'Build from public/ui/bible.css and cite the rules in each component; node scripts/ui-bible.mjs --brief lists them and the same command without --brief checks the branch.',
}

export const PROFILES: Profile[] = [
  PLAYER_ENCOUNTER,
  {
    id: 'commons-exhibit-game-v1',
    match: { artifactType: ['exhibit', 'commons-exhibit'] },
    games: /^(?:commons-shared-foundation-001|[a-z0-9._-]*exhibit[a-z0-9._-]*)$/,
    requirements: [
      {
        id: 'exhibit-game-design',
        why: 'An exhibit can pass a technical walk while its choices and consequences remain invisible to the player.',
        sources: ['records/commons-exhibit-development-recipe-001', 'records/weed-commons-hermes-exhibit-game-design-001'],
        produced: 'exhibit-game',
        authorJudges: 'Whether the player understands the invitation and enjoys making the discovery in character.',
        fix: 'Publish an exhibit-game.json beside the encounter. Define states, legal actions, visible consequences, recovery, completion and continuity. Demonstrate each in uncoached play.',
      },
      UI_BIBLE,
      {
        id: 'exhibit-art-direction',
        why: 'The exhibit skipped art direction and character point of view review.',
        sources: ['records/commons-exhibit-development-recipe-001', 'records/global-user-ui-bible-v0-1'],
        produced: 'art-direction',
        runtime: ['browser-preflight'],
        authorJudges: 'Appearance and joy in the Commons at phone and desktop sizes.',
        fix: 'Record art direction with aesthetic-contract and a visual precedent. Capture the encounter from the character point of view.',
      },
    ],
  },
  {
    id: 'gm-encounter-v1',
    match: { artifactType: ['gm-encounter'] },
    games: /^(wendell-gm-encounter|gm-encounter)[a-z0-9._-]*$/,
    requirements: PLAYER_ENCOUNTER.requirements.map((r) => (r.id === 'gm-motion' ? GM_TALKING_MOTION : r)),
  },
  ...(['character', 'environment', 'ui-surface'] as const).map((kind): Profile => ({
    id: `${kind}-contract-v1`,
    match: { artifactType: [kind] },
    // This known exhibit also needs a preflight before its first file exists.
    games: kind === 'ui-surface' ? /^living-bibliography-[0-9]+$/ : /(?!)/,
    requirements: [
      {
        id: `${kind}-design-contract`,
        why: `A ${kind} reached Wendell before any code measured it against its design contract (palette, silhouette, `
          + 'budget, rig): the rejected FLAME faces, the hair drift and the neck colour all passed the old checks.',
        sources: [CONTRACTS],
        conformance: { entityKind: kind },
        authorJudges: 'Taste: whether it reads as the Calrunian style. The contract only measures what code can measure.',
        fix: `Declare the ${kind}'s design contract (backend/app/contracts, entity_kind "${kind}") and run `
          + 'scripts/box/conformance.py on the box against the produced files; submit the contract and the signed conformance.json.',
      },
      ...(kind === 'ui-surface' ? [UI_BIBLE] : []),
    ],
  })),
]

export type Selectors = { artifactType?: string; campaign?: string; goal?: string; quest?: string; move?: string }

export function profilesFor(sel: Selectors): Profile[] {
  return PROFILES.filter((p) => typeof sel.artifactType === 'string' && p.match.artifactType.includes(sel.artifactType)
    && (['campaign', 'goal', 'quest', 'move'] as const).every((k) => !p.match[k] || !sel[k] || p.match[k]!.includes(sel[k]!)))
}

export function profileForGame(game: string): Profile | null {
  return PROFILES.find((p) => p.games.test(game)) ?? null
}

export function declaresUI(brief: unknown, done: unknown) {
  return [brief, done].some(s => typeof s === 'string' &&
    (/\bartifactType[\s:=]+['"]?ui-surface\b/i.test(s)
      || /\bplay\s+(?:https?:\/\/[^/\s]+)?\/live\/[\w.-]+\/[\w./-]+\.html?\b/i.test(s)
      || /\bsigned-in Commons\b/i.test(s) && /\b(?:approved models|in-world interaction)\b/i.test(s)))
}
