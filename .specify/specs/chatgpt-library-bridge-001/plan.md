# Plan: ChatGPT Library Bridge 001

## Inheritance

| Record | What it fixes |
| --- | --- |
| `foundry-chatgpt-artifact-last-mile-001` | the blocker: generated originals reach ChatGPT as files, and no client binding supplies them |
| `foundry-chatgpt-last-mile-001-receipt-2026-12-01` | what #1118 and #1129 actually land, and that the direct binding is unverified |
| `artifact-bridge-convergence-002` | producer ingress, deposit, registration and recipient authorization are four separate claims |
| `artifact-registration-source-reconciliation-003` | the deployed source and what it does with namespaces |
| `artifact-ingress-001a-independent-readback-002` | index persistence is proven, byte persistence is not |
| `artifact-registration-001-independent-review-1255` | PR #1255 is a fixture, not a mobile proof |
| `communion-foundry-006-grant-convergence` | reading entitlement is not execution authority |
| `foundry-third-failure-wake-up-001` | two bounded remediations, then stop and research again |
| `visual-reference-portability-001` | five originals, hashed, not transferable bytes |

## Where the boundary is (external, current)

Official pages: `developers.openai.com/plugins/reference`, `.../plugins/build/chatgpt-ui`, `.../plugins/build/extensions`,
and the OpenAI MCP Extensions spec `github.com/openai/mcp-extensions/blob/main/docs/spec.md`.

- `openai/fileParams` is a *ChatGPT extension*, not part of the MCP Apps standard. The reference page now opens with a
  warning that it documents the legacy `window.openai` API.
- The model-visible argument is normalised by the host to a bare string; the *execution-time* value is the file object.
  So a string reaching the server is a host failure, not a schema defect.
- `window.openai.selectFiles()` opens the library picker and returns `{ fileId, fileName, mimeType }[]`. It is
  desktop-web only; the platform table gives "Extended forms" as Not supported on iOS, and an iOS measurement found
  `selectFiles` absent while desktop web had it.
- `window.openai.uploadFile(file, { library: true })` is a widget-side upload; a native `<input type="file">` inside a
  widget has no picker in the iOS app.
- `fileParams` does reach iOS through conversation attachments, but issue #237 measured the key absent in 264 of 2,760 calls
  (9.6%, 2026-08-15 to 09-14), and #185 reports string presentations and `chat_upload://` placeholders.
- A generated image arrives as `/mnt/data/...`; OpenAI Support states it "isn't a URL that your remote MCP server can fetch
  directly". No documented conversion to `file_id` exists.

## Decision

No new picker, no new registry, no new storage. On desktop web the supported route is the host's own picker; on iPhone it
is the conversation attachment, which is already the declared route. What the project adds is the smallest thing it can add
honestly: the refusal names the unsupported presentation and the route that works, and the tool description says which
surface has which picker. A host capability this project cannot reach is reported, never simulated.

## Test story

- Server refusal for a text, a path, a missing file and a malformed object: `src/lib/board/__tests__/foundry-attachments.test.ts`.
- The tool contract: `src/app/api/mcp/__tests__/route.test.ts` asserts `_meta` and the object schema.
- Host qualification: desktop web and iPhone, one synthetic PNG, in one run of the diagnostic in `research.md`.
