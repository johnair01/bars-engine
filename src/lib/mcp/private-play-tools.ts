/** The private BAR play tools, defined once and folded into the Council MCP registry. Auth is checked at call time. */

/**
 * Whose BAR a play call reads or moves. A call with no playerId plays the signed-in player's own. A call that names
 * someone else plays for them only when the same check the plant path uses lets it: a named worker's live claim for its
 * own character, or the owner's admin grant for a character or test player who lives in the game. A real person is
 * never played for. So a character that planted headless can also water, read and pick what it planted
 * (weed-character-can-plant-but-not-tend-headless-20270102-001).
 */
export async function playerForPlay(tool: string, signedIn: string, args: Record<string, unknown>,
  playsAs: (playerId: string) => Promise<boolean>): Promise<{ ok: true; playerId: string } | { ok: false; why: string }> {
  const asked = typeof args.playerId === 'string' ? args.playerId.trim() : ''
  if (asked && asked !== signedIn && tool === 'play_record_reading')
    return { ok: false, why: 'A reading is a person\'s own felt report, so only the signed-in player records one; a character waters and picks with play_say.' }
  if (!asked || asked === signedIn) return { ok: true, playerId: signedIn }
  if (await playsAs(asked)) return { ok: true, playerId: asked }
  return { ok: false, why: 'A play call for another player needs that character\'s live work claim (workSession and ticket) or the owner\'s admin grant, and a real person is only ever played by their own sign-in.' }
}

/** The fields that let a call play for a character: the same ones farm_world_change takes for a plant. */
const AS_CHARACTER = {
  playerId: { type: 'string', description: 'Character to play for, by its claim.' },
  ticket: { type: 'string' },
  workSession: { type: 'object' },
}

export const PLAY_TOOL_NAMES: ReadonlySet<string> = new Set(['play_read', 'play_say', 'play_record_reading'])

export const PLAY_TOOLS = [
  {
    name: 'play_read',
    title: 'What can I do next in my BAR?',
    description: 'Play the core loop in chat. Answer a BAR\'s state and its next moves, numbered, as the exact `text` to show '
      + 'the player word for word. Pass the player\'s own words as `text`; the server reads them '
      + 'with no model. Writes nothing. A BAR is private to its player.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name: lowercase letters, digits and dashes, e.g. `dinner`.' },
        text: { type: 'string', description: 'Optional: what the player said, in their own words.' },
        round: { type: 'integer', description: 'Optional completed native BAR round to read back privately.', minimum: 1 },
        ...AS_CHARACTER,
      },
      required: ['game'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'play_say',
    title: 'Pick a move in my BAR',
    description: 'Apply the player\'s pick: `say` is the number (or id) of a move play_read offered, with the player\'s '
      + 'words after it when the move asks a question, e.g. "2: a dinner for my neighbours". `digest` is the state the '
      + 'player saw. Show the answer\'s `text` word for word. An unoffered move or a stale digest changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name.' },
        say: { type: 'string', description: 'The player\'s pick: a number from the list, then their words if asked.' },
        digest: { type: 'string', description: 'The digest from the answer the player saw.' },
        sourceSeedId: { type: 'string', description: 'A carried Commons seed of this game, the player\'s own.' },
        goalId: { type: 'string', description: 'Optional: the player\'s LensGoal this BAR serves.' },
        campaignId: { type: 'string', description: 'Optional campaign reference to bind on the first plant.' },
        ...AS_CHARACTER,
      },
      required: ['game', 'say', 'digest'],
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: 'play_record_reading',
    title: 'Confirm my private energetic reading',
    description: 'Save an explicit human-confirmed five-element before or after reading on the native private BAR. Never '
      + 'infer or fill missing ratings, and never write a simulated dice specimen as a human reading. The paired reading '
      + 'stays persisted independently of settlement; an eligible confirmed shift is reconciled once through the existing '
      + 'issuance resolver, separate from the BAR\'s one birth coin.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name.' },
        digest: { type: 'string', description: 'The digest from the answer the player saw.' },
        when: { type: 'string', enum: ['before', 'after'], description: 'Before practice or after the confirmed outcome.' },
        reading: { type: 'object', description: 'satisfied and dissatisfied objects, each keyed wood, fire, earth, metal, water with integer ratings 0-5.' },
      },
      required: ['game', 'digest', 'when', 'reading'],
    },
    annotations: { readOnlyHint: false },
  },
]
