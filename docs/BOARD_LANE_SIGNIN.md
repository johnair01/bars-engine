# Signing a token lane in to the Council Board

Wendell, 2026-12-18 (board row `kaggle-token-lanes`): "Sign each lane in". Since PR 1496 the board's Kaggle steward is
whoever signs in as the steward player, through any client. The token lanes carry no player, so they sign in the way
the claude.ai connector does: OAuth with PKCE against the board's own sign-in. The helper is
`scripts/board/board_oauth.py` (Python standard library only).

## What signing a lane in gives it

Everything Wendell's read-write sign-in gives, on the whole board: Kaggle, but also posting rows, closing tickets and
the rest. The board cannot tell one lane's sign-in from another's except by the client name the helper registers
(`Council Board lane: <lane>`, shown by `whoami`). A refresh token is not revocable one at a time: the board's tokens are
signed, not stored, so cutting one lane off means changing `MCP_OAUTH_SECRET` (which signs every connector out) or
removing the player's council access.

## The steps, once per lane (Wendell's part)

1. On his Mac, with a browser signed in to bars-engine as the steward account:
   `python3 scripts/board/board_oauth.py signin --lane freebuff`
   The consent page opens; choose read and write. The tokens land in `~/.config/council-board/freebuff.json` (0600).
2. `python3 scripts/board/board_oauth.py export --lane freebuff` prints `COUNCIL_BOARD_CLIENT_ID` and
   `COUNCIL_BOARD_REFRESH_TOKEN`. Put both in that lane's secret store. They never go in a repo, a ticket or a chat.
3. In the lane: `python3 scripts/board/board_oauth.py whoami --lane freebuff` should name the steward player.

Every refresh issues a new 30-day refresh token and the helper keeps it in its token file. A lane that runs at least
once a month and keeps that file never needs him again. A lane whose files do not survive (a fresh container each run)
starts from the secret each time, so it needs a new `signin` and `export` about every 30 days.

## Lane by lane (checked 2026-12-18)

| Lane | How it reaches the board today | Native OAuth for remote MCP | How it uses the helper |
| --- | --- | --- | --- |
| Freebuff | `WORK_TOKEN_FREEBUFF` on `/api/work` | Codebuff's docs list stdio servers and remote servers with static headers only; no OAuth | `proxy --lane freebuff` as a stdio MCP server |
| DeepAI | `WORK_TOKEN_DEEPAI` on `/api/work` | Not established: nothing in the repo or found online says what its MCP client supports | `proxy` if it takes a stdio server, else `token` in a shell step |
| Zo | `WORK_TOKEN_ZO` on `/api/work` | Zo's docs describe Zo as an MCP server with a static key; nothing on Zo as a client of remote servers | `token` or `proxy` from Zo's shell |
| Calrunian | `COUNCIL_MENU_TOKEN` from `scripts/box/calrunian_worker.py` | Not applicable: plain Python on the box | `from board_oauth import access_token` |
| Unattended Claude worker | `WORK_TOKEN_CLAUDE` on `/api/work` | Claude Code signs in to remote MCP servers itself, but that sign-in needs a browser, which an unattended run lacks | `proxy --lane claude` as a stdio MCP server |

The helper is the one path that works for all of them, because every lane can run a command. The work queue
(`/api/work/claim` and the rest) keeps its lane tokens; only `/api/mcp` takes the sign-in.

Sources for the table: https://www.codebuff.com/docs/tips/mcp-servers and the Zo MCP listing at
https://mcpservers.org/id/servers/docs-zocomputer-com-mcp-server.
