# Spec: BARS Engine Council Gateway (read-only ChatGPT access)

game: no
intake: not a game or world brief (access to the board's own tools; no player sees it)

## The ask

> "Create a Spec Kit for BARS Engine — Council Gateway. Inspect the existing canonical MCP server at /api/mcp and its
> OAuth implementation. The objective is authenticated, read-only access from normal ChatGPT conversations on iOS."
> (Wendell, 2026-11-30, project thread "Open the council board to ChatGPT read-only")

> Later the same day: "Support both read and write operations ... Read-write access is explicitly desired." and
> "We can do read write." (Wendell, 2026-11-30)

**Who it is for:** Wendell, working the Council Board from ChatGPT on his iPhone.
**What changes:** ChatGPT becomes one more environment for the board, with read and write. The existing sign-in
already grants read and write (`council`). This change adds an optional read-only grant (`council:read`) for a
connection he wants to hold at read, and writes down what the server enforces versus what only instructions ask.

## Findings from the inspection of /api/mcp (2026-11-30)

- One server, `src/app/api/mcp/route.ts` (version 1.7.0): 37 tools, skills over MCP (`skills/list`, `skills/get`),
  `resources/*`, MCP 2026-07-28 and earlier versions on one endpoint.
- Two ways in: the council bearer token (`COUNCIL_MENU_TOKEN`, agents) and an OAuth 2.1 access token (claude.ai).
- OAuth (`src/lib/mcp-oauth/`): authorization code with PKCE S256, public clients, dynamic registration (RFC 7591) and
  client-ID metadata documents, RFC 9728 protected-resource metadata, RFC 8414 server metadata. Tokens are stateless
  signed JWTs; the audience is the MCP endpoint. Only a signed-in bars-engine admin can approve.
- Before this change every OAuth token carried one scope, `council`, and the route never read it. Nothing separated
  read from write. 14 tools write (see the tasks); 23 carry `readOnlyHint: true`.
- `readOnlyHint` is advice to a client, not enforcement. It cannot be the gate.

## Requirements

- **FR-001** A second scope, `council:read`, exists beside `council`. Both are advertised in the server and
  protected-resource metadata and in dynamic registration.
- **FR-002** The person who signs in picks the grant on the consent page: read and write, or read-only. The client's
  requested scope cannot widen it. A request for `council:read` alone is offered read-only and nothing else; a forged
  full approval on that page is refused. ChatGPT is not clamped: it may be given read and write.
- **FR-003** The grant is signed into the code, the access token and the refresh token. A refresh keeps it. A token
  with no scope claim is read-only (fail closed).
- **FR-004** `tools/call` with a read-only grant runs only tools on a deny-by-default list in `src/lib/mcp-oauth`. Any
  other name, a legacy alias of one, or an unknown name is refused with HTTP 403, JSON-RPC code -32003 and a
  `WWW-Authenticate: ... error="insufficient_scope"` header, before any handler runs (the look card's tools run first
  in the route, so the check sits ahead of both).
- **FR-005** `tools/list` for a read-only grant returns the read tools with their canonical definitions unchanged
  (same objects, filtered). Skills, `resources/list` and `resources/read` are unchanged: they only read.
- **FR-006** The council token, and tokens already issued with `council`, behave exactly as before. Claude's
  connector keeps working with its current scope.
- **FR-007** No second server, route or database. The change is the scope, the consent page and one check in the route.
- **FR-008** A test fails if the deny-by-default list and the tools' `readOnlyHint` flags drift apart.

## ChatGPT compatibility (OpenAI docs read 2026-11-30; pages came back in part as summaries)

Verified in OpenAI's plugin docs (developers.openai.com/plugins/...): remote MCP over streamable HTTP; OAuth 2.1 with
PKCE S256; Client ID Metadata Documents preferred, dynamic registration still supported when `registration_endpoint`
is present; the server must verify signature, issuer, audience, expiry and scope and answer 401 with
`WWW-Authenticate`; no client-credentials grant. Our server already does all of this, so the endpoint should register
directly with no gateway. Annotations (`readOnlyHint`, `destructiveHint`) steer ChatGPT's confirmation behavior.

Not stated in the docs read, so unverified until Wendell's phone test: that a Plus account can add a custom MCP server,
that it works in ordinary iOS chats, how a write call is confirmed, whether `search`/`fetch` are mandatory (one source
says required, the docs say "should"; this server has neither), and whether resources, skills or images reach the
model. Sites is not needed on the evidence so far.

## Enforcement versus instructions

Enforced by the server today: sign-in requires a bars-engine admin; scope `council:read` reaches read tools only
(this change); `remove_live_file` asks for confirmation through elicitation; `put_live_files` and `revert_live_file`
keep a revert path; rows go through `post_rows` validation (pass, lane, sealed-pass checks).
Instruction only, with no server gate: "canon changes need his approval", "significant live game changes need his
look first", and the Six Faces reach test before a question. A `council` token can call every write tool on any
board; there is no per-tool approval, per-strand scope or audit identity that names ChatGPT apart from Claude beyond
the `client` field in `whoami`. Gap for a later decision: a `council:write-safe` middle scope that withholds
`remove_live_file`, `revert_live_file` and `put_live_files`. Not built, to avoid solving a hypothetical.

## Not in scope

- ChatGPT's `search` and `fetch` tool convention (needed for Deep Research only, not for normal chats). A follow-up
  could add them as read-only tools on the same route.
- Per-tool or per-strand read scopes; revocation of an issued token before it expires (access 1 hour, refresh 30 days,
  as today; rotating `MCP_OAUTH_SECRET` revokes all).
- Changing annotations on existing tools (`destructiveHint` is false on the remove and revert tools; setting it true
  would make ChatGPT ask first, but it alters canonical tool definitions, so it waits for his ruling).
- A non-admin reader. Sign-in still requires a bars-engine admin account.

## Proof

`npx vitest run src/lib/mcp-oauth` (tests under "the read-only grant"): authenticated `tools/list` shows only read
tools; `pipeline_status` returns for a read-only token; every write tool, a legacy alias and an unknown tool are
rejected with 403; refresh keeps the grant; an old token with no scope is read-only; the council token still lists
the write tools.
