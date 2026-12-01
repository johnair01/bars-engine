# Plan: Council Gateway

## Design

1. `src/lib/mcp-oauth/index.ts`: `SCOPE_READ = 'council:read'`, `SCOPES_SUPPORTED`, `READ_ONLY_TOOLS` (explicit
   allowlist of 23), `toolAllowedFor(scope, tool)`, `grantsOffered(scope, redirectUri)`, the grant carried through
   `createCode`, `tokens`, `exchangeCode`, `exchangeRefresh` and `verifyAccessToken` (`grantOf`: anything but
   `council` is read-only).
2. `/api/mcp/oauth/authorize`: the consent page offers "Connect (read and write)" and "Connect read-only", or
   read-only alone when `grantsOffered` says so. The offer is signed into the form (`offered`), so POST can refuse
   a full approval the page never offered. `decision=approve` keeps meaning the full grant.
3. `/api/mcp` (scopes only; no tool definition changes): `Principal.scope`; `tools/list` and `whoami` filter by `toolAllowedFor`; `tools/call` checks it first.
4. Well-known metadata: `scopes_supported: ['council', 'council:read']`.

## Why an allowlist and not `readOnlyHint`

A hint added to a writing tool by mistake would open it. The allowlist is explicit; FR-008's test fails if the two
disagree, so a new read tool needs a deliberate edit in both places.

## Why the person picks the grant

A client's requested scope is not trusted to widen access. The consent page makes the grant a human choice. Read and
write is the default for ChatGPT, as he ruled; read-only stays one button away.

## Constitution check

- Commons first: no new dependency; the signing helper in `src/lib/wa/jwt.ts` is reused.
- Questions go to the board: none pending. One open choice is recorded in the report: whether to add `search` and
  `fetch` for Deep Research.
- Local test: `npx vitest run src/lib/mcp-oauth`; build check `scripts/local/check.sh --build`.
