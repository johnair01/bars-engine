# The two-line hook in src/app/api/mcp/route.ts

`src/app/api/mcp/route.ts` is 84 KB. This integration writes whole files and cannot carry a file that size, so the
hook is committed as `mcp-route-hook.patch` beside this note. Apply it with:

```bash
git apply .specify/specs/mcp-events-summoning-bell-001/mcp-route-hook.patch
npm run check:registry   # stays green: no exported line moves
npx tsc --noEmit         # no error in the file
```

What the two lines do:

1. **Advertise.** `CAPABILITIES.extensions` gains `'io.modelcontextprotocol/events': { delivery: ['webhook'] }`, so
   `server/discover` and `initialize` name the extension. Without this a client has nothing to subscribe with.
2. **Dispatch.** `events/*` methods are answered by `eventsMethod` from `@/lib/mcp-events/methods`, with the caller's
   client id (`who.clientId` for an OAuth connection, `council-token` for a token sign-in) and whether the grant can
   write (`scopeOf(who) === SCOPE`). The import is dynamic so the route's load cost does not change.

Both edits were applied in the worktree this branch was written in: 25 tests pass, `check:registry` matches, and
`tsc --noEmit` reports no error in the file. Only the transmission failed, not the change.

Until the patch lands, the live server still advertises `skills` alone: the library, the tables, the fixture and the
retry path are all in place, but nothing yet answers `events/subscribe` on the deployed endpoint.
