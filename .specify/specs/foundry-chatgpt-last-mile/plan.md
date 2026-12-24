# Implementation plan

Extend what already exists. There is one private reference store (`refs/` in the board content store) and
one research record per study; the three doors below all write it, so no new registry and no second copy.

## The doors, and what each one is for

| Door | Takes | Bounds | Who can open it |
| --- | --- | --- | --- |
| `publish_research_image` (MCP) | one host file: `file_id` + temporary `oaiusercontent.com` URL, declared as `_meta: openai/fileParams` | 4 MiB original, 3 MiB published | a write grant (user-authorized) |
| `/board/foundry-upload` (owner page) | raw multipart bytes, images and GLB models, with approval, baseline and expected SHA | 4 MiB per request | the Council owner |
| `/api/board/foundry-files` (#1118, merged) | 4 MiB chunks, then one finalize | 32 MiB whole | a session token |

Reads: `list_research_references` then `read_picture` (image) or `read_research_model` (GLB). The
original is also fetchable by the owner at `/api/board/foundry-images?sha=<sha>`.

## Which one the last mile uses

1. **Direct, preferred.** The connector gives the model a `file` object for the generated image, the
   model calls `publish_research_image`, the server fetches the temporary URL, hashes and stores it. No
   user action between generation and storage. The tool declares `openai/fileParams`, so a client that
   supports the field gets the binding; a client that does not will not offer it and the call fails with
   the declared error instead of a silent no-op.
2. **Owner page, when the file is in the owner's hands.** The owner offers the file; the same service
   hashes it; the receipt carries the reference ID.
3. **Chunks, when the file is bigger than one request or comes from a shell.** `scripts/foundry_file.py`
   or the route directly.

The Drive upload stays as interim transport only; it is not the fix and the record says so.

## Coordination with the open pull requests

- **#1118 (merged).** Its chunk route, `foundry-file` record type and shell client are kept unchanged.
  `findResearch` now keeps three record types out of research search: `visual-reference`,
  `model-reference`, `foundry-file`.
- **#1117 (open).** It adds a GLB to `put_picture`/`read_picture` under the public stills namespace with
  base64 and a 3 MB bound. The model path here is a `model-reference` record in the private refs
  namespace, read by `read_research_model`, so #1117 duplicates it in a store shape that cannot carry
  approval or a baseline. Its glTF header check and length check are the same idea; that idea lives here.
  #1117 should not merge as a second model path: supersede it, or land only a shared header check.

## What is proven, and what is not

Proven in code and tests: hash refusal, the container check, dedupe on retry, the owner gate, the
embedded-resource read, the three reference types, the chunk round trip (from #1118's suite).

Not proven, and it needs a live receipt: that a ChatGPT connector passes a generated image as `file`. If it
does not, the boundary is recorded as "client platform offers no file binding" and the owner page is the
named fallback — never a manual download.
