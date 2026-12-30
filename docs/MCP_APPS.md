# Council Board MCP Apps

The Council Board MCP server (`/api/mcp`) speaks MCP Apps (SEP-1865). A host that supports the extension can draw the
board's cards and screens beside the chat, and the buttons in those views call the server's own tools. A host without
the extension gets the same tools and the same text answers.

## What the server publishes

The server advertises the extension in `initialize` and `server/discover`:

```json
{ "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } } }
```

`resources/list` and `resources/read` serve three `ui://` views. Each carries `_meta.ui.csp` naming the board origin
and two font origins, and no connect domain. The views reach the network only through the host.

| Resource | View | Tools that draw it |
| --- | --- | --- |
| `ui://council-board/look-card.html` | One look or a hand of up to five looks, with the move buttons for its kind | `show_look`, `deal_deck`, `answer_look`, `fold_look` |
| `ui://council-board/play-card.html` | A player's private BAR: state text, legal moves, digest and the update controls | `play_read`, `play_say`, `play_watch` |
| `ui://council-board/board-view.html` | The Council Board screens: open questions, rows, answers, top decisions and the evening close | `list_open`, `read_rows`, `read_answers`, `decision_queue`, `close_read`, `close_say` |

Tools that draw a view declare `_meta.ui.resourceUri` (and the older flat `ui/resourceUri` key). Their result keeps the
exact text first, then adds `structuredContent` for the view and `_meta.ui.resourceUri`, so a client that draws no view
still reads the text.

## Server modules

- `src/lib/mcp/apps.ts` adapts the `@modelcontextprotocol/ext-apps/server` helpers to the board's hand-written JSON-RPC
  route. `appTool` normalises a tool's UI metadata; `appResource` records a view and its read callback; `clientSupportsUi`
  reads the client's extension capability.
- `src/lib/mcp/apps-resources.ts` registers the three views before the first request.
- `src/lib/mcp/board-app.ts` builds the board screens from tool answers (`boardScreen`, `withBoardScreen`). It is pure.
- `src/lib/mcp/board-app-html.ts` draws `ui://council-board/board-view.html`.
- `src/lib/board/look-app/look.ts` and `view.ts` hold the look card and its resource metadata.
- `src/lib/cultivation/chat/card.ts` and `card-html.ts` hold the play card and its data page at `/board/play/<game>`.
- `src/lib/mcp/council-route-api.ts` answers `play_read`, `play_say` and `play_watch` with the play card result.
  `src/lib/mcp/private-play-tools.ts` lists the private play tools.

## How a view calls a tool

Every view loads the pinned apps bundle (`window.McpExtApps`) and connects with an explicit transport:

```js
const app = new McpExtApps.App({ name, version }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: true });
app.ontoolresult = (result) => { /* take result.structuredContent */ };
const transport = new McpExtApps.PostMessageTransport(window.parent, window.parent);
app.connect(transport);
```

A view never calls `fetch`. A button press calls `app.callServerTool({ name, arguments })` and the host forwards it to
`/api/mcp`. Links open with `app.openLink`. The view redraws only from the tool's answer, so another client sees the same
bytes for the same state.

## Play card updates with `play_watch`

A player's BAR can change while its card is open. Another client, or the engine, can move it. `play_watch` reads the
player's private row and answers the current card with `changed: true` when its digest differs from the digest the card
shows. It writes nothing.

The play card calls `play_watch` in three places: from its "Check for updates" button, every 20 seconds while the page
is visible and the host is connected, and when the page becomes visible again or the window regains focus. When the
digest moves, the card takes the new state, keeps open words only if the same move is still offered, and says that the
BAR changed. `play_say` keeps its digest guard: a stale pick is refused with the refreshed list.

## Host matrix

`src/lib/mcp/__tests__/host-matrix.test.ts` checks every view against two host profiles:

- a full UI host with display modes, server tools, open links and model context;
- a minimal UI host with inline display only and no extra host capabilities.

For each view it checks the handshake (`ui/initialize`, `initialized`), the tool result path, a refused tool call, that
display modes stay optional, that the view calls only its own tools, that it uses no direct network API, and that every
remote URL in the page is covered by the CSP the server advertises. A separate case checks a host without the UI
extension. `src/lib/mcp/__tests__/board-app.test.ts` covers the board screen builders and page. The older handshake test
in `src/lib/cultivation/chat/__tests__/mcp-apps.test.ts` runs a real `App` and `PostMessageTransport`.

## Add a new view

1. Build the view's data in a pure module. Keep the tool's text answer unchanged.
2. Register its `ui://` resource in `src/lib/mcp/apps-resources.ts` with a `_meta.ui.csp` block that names every remote
   origin the page loads.
3. Wrap each tool with `appTool` and set `_meta.ui.resourceUri` to the resource. Add the tool to the result metadata if
   it is dispatched by `council-route-api.ts` (see `withBoardScreen`).
4. Use `App` and `PostMessageTransport` with explicit `window.parent` as the view's window, and call tools only through
   the host.
5. Add the view to the host matrix test and check the CSP domains against the page's URLs.

## Vendored package

`@modelcontextprotocol/ext-apps` is pinned at 2.2.0. The browser bundle in
`src/lib/board/look-app/ext-apps-bundle.generated.ts` is rebuilt from the installed package by
`scripts/mcp/vendor-ext-apps.mjs`. The upstream commit, license and notice are in `vendor/ext-apps/`.
