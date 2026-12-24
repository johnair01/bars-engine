# The claude-team lane

Wendell, 2026-12-15: he has a Claude Team account as a backup to his own Claude usage, and wants Council Board work to
be picked up there. The `claude-team` lane is built like the `chatgpt` lane (`src/lib/work/chatgpt-lane.ts`,
`LANE_SPECS`): interactive and pull-only, claimed only by a session signed in to an allowlisted OAuth identity. It stays
apart from the `claude` lane, which waits for the unattended worker.

## What it does

- `lane_availability` lists `claude-team` as `kind: interactive`, `requiresOwnIdentity: true`.
- Work reaches it only by name: `steer_ticket` with `lane: "claude-team"`, or a ticket whose order names it
  (`post_ticket` with `lanes: ["claude-team"]`, or `["claude-team", "claude"]` to fall back to the claude lane while
  the claude-team lamp is out). Automatic routing and the ceiling overflow never send work there.
- A session on the allowlist works it with six tools, the chatgpt lane's renamed: `claude_team_claim`,
  `claude_team_checkpoint`, `claude_team_context`, `claude_team_renew`, `claude_team_release`, `claude_team_complete`.
  The claim, fence, checkpoint, lease and evidence rules are the chatgpt lane's.
- A ChatGPT grant cannot work this lane, and a claude-team grant cannot work the chatgpt lane, even for the same person.
- No token pulls it: `POST /api/work/claim?lane=claude-team` is refused for the council token and for any
  `WORK_TOKEN_CLAUDE_TEAM`.

## The two settings

Set both on the bars-engine Vercel project, Production environment, then redeploy. Until both are set the lane is
closed and every `claude_team_*` call is refused. `tools/list` and `whoami` show each lane's
tools only to a client that lane admits (`src/lib/mcp/tool-catalog.ts`).

| Setting | Value |
| --- | --- |
| `CLAUDE_TEAM_LANE_PLAYER_ID` | The bars-engine player the Team account's connector signs in as. |
| `CLAUDE_TEAM_LANE_CLIENT_SHA256` | The SHA-256 of that connector's OAuth client id. Several hashes may be listed, separated by commas (for example the claude.ai connector and Claude Code on the Mac). |

To read both values, connect from the Team account (below) and call `whoami`. It answers `player` and `clientSha256`;
those two go into the settings as they are. When the settings match, `whoami` answers `workLane: { lane: "claude-team" }`.

## Connecting a Team-account session to the board

The board's MCP server is `https://bars-engine.vercel.app/api/mcp` (OAuth 2.1, PKCE; the sign-in page needs a
bars-engine admin account; press "Connect (read and write)", since the lane needs the `council` grant).

- **claude.ai, signed in to the Team account:** add a custom connector with that URL and sign in. Claude Code
  sessions started from claude.ai on that account use the account's connectors.
- **Claude Code in a terminal, signed in to the Team account:**
  `claude mcp add --transport http council-board https://bars-engine.vercel.app/api/mcp`, then `/mcp` in a session
  to sign in. This registers its own client, so it has its own client id and hash. Removing and adding the server
  again registers a new client, and the new hash has to be added to the setting.

## Telling the Team account apart from his own account

The board never sees which Claude account is calling. It sees two things: the bars-engine player that signed in, and
the OAuth client. A claude.ai connector's client id is claude.ai's own client metadata address
(`https://claude.ai/oauth/mcp-oauth-client-metadata` in this repository's tests), and it is probably the same for
every claude.ai account. So if his own account's connector and the Team account's connector both sign in to bars-engine
as the same player, the board cannot tell them apart, and his own account could claim in this lane too.

Two ways keep them apart, and either is enough:

1. Sign the Team account's connector in to bars-engine as a separate admin player used only from the Team account, and
   put that player in `CLAUDE_TEAM_LANE_PLAYER_ID`.
2. Allowlist only Claude Code clients registered from the Team account (their client ids are unique), not the claude.ai
   connector's hash.
