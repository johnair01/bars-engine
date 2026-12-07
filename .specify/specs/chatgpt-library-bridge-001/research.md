# Research: ChatGPT Library Bridge 001

Two inheritances: what this repo already built, and what the host actually supports. They are kept apart.

## Internal inheritance (bars-engine, default branch, source read)

- `src/app/api/mcp/route.ts` declares `publish_research_image` with `_meta: { 'openai/fileParams': ['file'] }` and a
  `file` object requiring `download_url` and `file_id`, and declaring `mime_type` and `file_name`. That matches the
  documented contract exactly.
- `src/lib/board/foundry-attachments.ts` fetches one host file: object only, `*.oaiusercontent.com` over HTTPS, no
  credentials, no port, `redirect: 'error'`, 15-second timeout, 4 MiB cap.
- `src/lib/board/foundry-images.ts` preserves the original under its own SHA-256, reads it back, and writes one private
  reference with approval, baseline and refinement. `src/lib/board/foundry-files.ts` carries anything larger in 4 MiB chunks.
- `src/app/api/board/foundry-images/route.ts` and `src/app/board/foundry-upload/upload.tsx` are the owner's raw-byte page.

Conclusion: nothing is missing in the store, the hash, the private namespace or the receipt.

## External inheritance (consulted 2026-12-04, current official pages)

1. `developers.openai.com/plugins/reference` — "Reference for the legacy `window.openai` APIs." `_meta["openai/fileParams"]`
   is `string[]`; each listed field must resolve to a file object, `{ download_url, file_id, mime_type?, file_name? }`.
   Approved plugins reject a schema that omits any of the four or requires more than the two. Runtime values are snake case;
   `download_url` and `file_id` are always present, the other two may be omitted.
2. `developers.openai.com/plugins/build/chatgpt-ui` — File APIs: `uploadFile`, `selectFiles` (returns
   `{ fileId, fileName, mimeType }[]`, "already authorized for the current plugin"), `getFileDownloadUrl({ fileId })`
   returning a *temporary* URL. `imageIds` in widget state is "optional".
3. `developers.openai.com/plugins/build/extensions` — extended forms: `x-openai-input` with `type: "resource"`, explicit or
   implicit selection, `userOptions.kind: "file"`. Explicit selection shows no upload input.
4. `github.com/openai/mcp-extensions/blob/main/docs/spec.md` — platform support table: "Extended forms" Supported on
   Desktop, Supported* on Web, **Not supported on iOS and Android**; "File resources" and "File opening" Desktop only.
   Requires MCP `2026-07-28` with multi-round-trip requests; direct connections keep legacy forms.
5. `developers.openai.com/plugins/build/mcp-server` — tool arguments are model-decided JSON; no file primitive.
6. `modelcontextprotocol.io/docs/extensions/apps` — the MCP Apps overview documents no host file-picking primitive at all.

## What the host does, measured by others (not by this chat)

- Issue #237 (2026-09-20, same widget, same account, one hour apart): `selectFiles` was a function on desktop web and
  absent in the iOS app; a native `<input type="file">` inside the widget opened no picker on either phone.
- Issue #237 aggregate (2026-08-15 to 09-14): the `file` key was absent on 264 of 2,760 calls (9.6%), flat daily on both
  chat and Work surfaces; the one same-call comparison was an iOS Work call that received a path instead of an object.
- Issue #185 (2026-09-19, iOS): a generated file passed as text was rejected before the connector,
  `INVALID_ARGUMENT: Expected type ['object'], got str`.
- Community, answered by OpenAI Support (2026-10-01): a generated image is passed as `/mnt/data/...`, which "isn't a URL
  that your remote MCP server can fetch directly"; the supported flow is a `file_id` with a temporary `download_url`.

## Findings

- The stored schema is correct; the *presentation* is host-side and documented as normalised to a string for the model.
- iPhone has no supported library picker in any documented surface. Conversation attachment is the only iPhone route, and it
  is lossy.
- No documented route turns a generated image into a fetchable file object.
- Expiry and size for `download_url` are undocumented; a temporary URL is all the reference says.

## Reproduction (not run in this chat)

Same widget build, one synthetic PNG, no library artifact. Log `hostContext.platform`, `typeof window.openai.selectFiles`,
the key names received, and whether the value is a string or an object, on desktop web and on iPhone. Then one
`getFileDownloadUrl` and one SHA-256 comparison. This chat has no ChatGPT client, so every row above is inherited, not
measured here.
