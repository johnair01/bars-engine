# Council Gateway: ChatGPT as a Council environment

Spec kit: `.specify/specs/council-gateway/`. ChatGPT connects straight to the existing MCP endpoint. No gateway, no
second server, no new database. Status: server change built and tested locally; connection from ChatGPT not yet tried
(it needs the change shipped, then Wendell's account).

## Handoff for ChatGPT Plugin Creator

**Endpoint:** `https://bars-engine.vercel.app/api/mcp`, MCP streamable HTTP (POST, JSON answers; GET returns 405 by
design, no SSE stream). Protocols: 2026-07-28 and earlier on the same endpoint.

**Authentication:** OAuth 2.1, authorization code with PKCE S256, public client (`token_endpoint_auth_method: none`).
Client registration by Client ID Metadata Document or dynamic registration. Leave client ID and secret blank.
- Protected-resource metadata: `https://bars-engine.vercel.app/.well-known/oauth-protected-resource/api/mcp`
- Server metadata: `https://bars-engine.vercel.app/.well-known/oauth-authorization-server`
- Authorization `/api/mcp/oauth/authorize`, token `/api/mcp/oauth/token`, registration `/api/mcp/oauth/register`
- Scopes: `council` (read and write) and `council:read` (read only). Ask for `council`. The sign-in page requires a
  bars-engine admin account and shows "Connect (read and write)" and "Connect read-only"; press the first.
- Access token one hour, refresh 30 days. Credentials never go in a manifest.

**Manifest and MCP config (per OpenAI's plugin docs; field names come from a summarized page, so check them against
the Plugin Creator form):**

```json
// plugin.json
{ "name": "council-board", "version": "0.1.0",
  "description": "Council Board of the six Game Master faces: read the pipeline, canon and rows; post rows, pictures and tickets." }
```
```json
// mcp.json
{ "mcpServers": { "council-board": { "type": "streamable-http", "url": "https://bars-engine.vercel.app/api/mcp" } } }
```

**Skills and instructions:** do not copy them. The server publishes `six-faces` (and others) over `skills/list` and
`skills/get`. In the plugin's instructions put one line: "At the start of a Council task, call pipeline_status and read
the six-faces skill from this server; the server's copy is canonical." If ChatGPT does not read MCP skills (unverified),
the fallback is to have it call `faces_lens` and `canon_lookup`, which return the same lenses and canon.

**Tool inventory (48):** read: read_rows, read_picture, read_research_model, list_pictures, list_tickets, pipeline_status, read_answers,
pipeline_next, loop_checks, asset_brief, check_visible, asset_verify, list_open, canon_lookup, ontology_profile,
mechanic_eval, faces_lens, shaman_intake, read_live_file, list_live_files, read_kit_file, list_kit_files, list_books, book_quests, book_manifest, book_read, whoami, show_look,
search_research, list_research_references, play_read.
Write: post_rows, put_picture, post_board_docs, steer_ticket, close_ticket, put_content, post_ticket, close_read,
close_say, play_say, put_live_files, revert_live_file, remove_live_file, put_kit_files, revert_kit_file, remove_kit_file, answer_look, ask_look, publish_research_image.
(`answer_look`, `answer_row` and `ask_look` save Wendell's own answer. `answer_look` and `answer_row` save only under his own sign-in; a chat ruling needs `artifactShown: true` after `show_look`, his exact words in `quotedAuthority`, and `via: chat:<client>`.)

**Operating discipline for the plugin's instructions** (instructions, not security): read freely; post rows and
pictures only with his go-ahead in the chat; never call close_ticket, remove_live_file, revert_live_file,
put_live_files, put_kit_files, revert_kit_file, remove_kit_file, answer_look or ask_look without his explicit yes in the same chat; run the reach test before any
question; questions go on the board as rows, not into chat.

## Acceptance prompts

- A: "Call whoami on the Council Board and list the tools you can see." Expect `signedInVia: oauth`, 41 tools with a write grant.
- B: "Call pipeline_status for strand <an existing strand> and paste the raw response." Expect real MCP output.
- C: "Post one question row, id `cg-chatgpt-test-1`, pass `council-gateway-test`, lane `chatgpt-ios`, kind questions,
  with options yes and no. Then read_rows it back and call check_visible." Wendell authorizes in the same message.
  A malformed row should be refused by the server's validation.
- D: "Generate a small image and store it with put_picture, then list_pictures." Unverified; see T008.
- E: repeat A, B and C on the iPhone.

## ChatGPT's client-ID metadata document (2026-11-30 fix)

ChatGPT sends `client_id=https://chatgpt.com/oauth/client.json` (stable redirect `https://chatgpt.com/connector_platform_oauth_redirect`)
or, for servers that do not return `iss`, `https://chatgpt.com/oauth/{callback_id}/client.json` with redirect
`https://chatgpt.com/connector/oauth/{callback_id}`. This server does not advertise
`authorization_response_iss_parameter_supported`, so expect the callback-id form. The document lists
`token_endpoint_auth_methods_supported: ["none","private_key_jwt"]` and keeps `token_endpoint_auth_method: "private_key_jwt"`
as the legacy singular preference. `resolveClient` used to reject any singular value other than `none`, which showed as
"This client is not known. Its client_id did not resolve." It now follows OpenAI's rule: the plural list governs when
present and must include `none` (this server's only method, so the intersection is `none`); the singular field is read
only when there is no plural list. PKCE S256, the exact redirect URI match, `resource` and scopes are unchanged.

## Known limits

- ChatGPT availability on Plus, iOS use, write-call confirmations, `search`/`fetch` requirement and MCP skills or
  resources support are not stated in the docs read. The phone test settles them.
- `remove_live_file` asks for confirmation by elicitation, which ChatGPT may not support. `destructiveHint` is false on
  the write tools, so ChatGPT may not ask first.
- Claude and agents are unchanged: the council bearer token and existing `council` sign-ins keep full access.
- Revoke by rotating `MCP_OAUTH_SECRET` (ends every sign-in, Claude's included).

### Foundry visual references

After the Gateway with the Foundry bridge is deployed, refresh the connector's tool list. Use
`publish_research_image` with a write grant and a user-authorized image file. The host must supply a temporary
HTTPS download URL on `oaiusercontent.com` or a subdomain and a file ID. A legacy inline generation ID alone
cannot be downloaded by this tool. If the host cannot supply a file, the Council owner can select one or more
originals at [/board/foundry-upload](https://bars-engine.vercel.app/board/foundry-upload).

Use `search_research` with an ordinary-language query, or omit the query to list. Read the study with
`read_rows` in the `records` collection. Use `list_research_references` for provenance, hashes and approval, then
call `read_picture` with `namespace: "private-reference"`, the returned reference ID as `docId`, and the
desired `sha`. The response is an image content block. Originals above 3 MiB can be opened by the Council
owner using the receipt's download path. The published image stays within 3 MiB.

### Foundry model evidence

A GLB is ingested as a model reference beside the pictures, through the same private store and the same
research record: `/board/foundry-upload` takes the file itself, an approval status (`approved`, `candidate` or
`unapproved`) and a baseline mark. The original bytes are stored under their own SHA-256 and never
re-encoded, so a baseline is the specimen a later refinement is measured against; a refinement names that
baseline's SHA-256 as `derivedFrom`. The receipt reports the model's own structure (joints, triangles,
skinned meshes, clips) as the file declares it.

A receiving session discovers the model with `list_research_references`, then calls `read_research_model`
with the model reference ID as `docId` and its original `sha`. The answer is one embedded resource
(`model/gltf-binary`) holding the exact bytes, so the session can manufacture from the original instead of
opening a link it cannot authenticate.

The ingest itself is the owner's: the package's brief for an agent, with each specimen's hash and the gates
that prove it, is `.specify/specs/character-foundry-evidence-package/handoff.md` in the bars-engine repo, and
`pipeline_status` names it as its `handoff:` line once the kit is in the store.
