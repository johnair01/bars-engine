/** The private BAR play tools, defined once and folded into the Council MCP registry. Auth is checked at call time. */
export const PLAY_TOOL_NAMES: ReadonlySet<string> = new Set(['play_read', 'play_say', 'play_record_reading'])

export const PLAY_TOOLS = [
  {
    name: 'play_read',
    title: 'What can I do next in my BAR?',
    description: 'Play the core loop in chat. Answer a BAR\'s state and its next moves, numbered, as the exact `text` to show '
      + 'the player word for word. Pass the player\'s own words as `text` when they ask what is next: the server reads '
      + 'them with no model and says what it heard. Writes nothing. The same state gives the same bytes on every client. '
      + 'A BAR is private to the signed-in player: it needs their own grant, and no other player or board read sees it.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name: lowercase letters, digits and dashes, e.g. `dinner`.' },
        text: { type: 'string', description: 'Optional: what the player said, in their own words.' },
        round: { type: 'integer', description: 'Optional completed native BAR round to read back privately.', minimum: 1 },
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
      + 'player saw. Show the answer\'s `text` word for word. A reply that names no offered move, or a stale digest, is '
      + 'refused with the list again and changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'The BAR\'s game name.' },
        say: { type: 'string', description: 'The player\'s pick: a number from the list, then their words if asked.' },
        digest: { type: 'string', description: 'The digest from the answer the player saw.' },
        sourceSeedId: { type: 'string', description: 'Existing carried Commons seed; must match game id and belong to you.' },
        goalId: { type: 'string', description: 'Optional native LensGoal this BAR serves; it must belong to the signed-in player.' },
        campaignId: { type: 'string', description: 'Optional campaign reference to bind on the first plant.' },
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
