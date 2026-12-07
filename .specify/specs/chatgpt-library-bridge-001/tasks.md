# Tasks: ChatGPT Library Bridge 001

Attempts on this feature: 1 of 3. The two bounded remediations are unspent.

## Done in attempt 1

- [x] Read the nine inherited records; the boundary they name is host-side, not storage-side.
- [x] Inspect `src/app/api/mcp/route.ts`, `src/lib/board/foundry-attachments.ts`, `src/lib/board/foundry-images.ts`,
      `src/lib/board/foundry-files.ts`, `src/app/api/board/foundry-images/route.ts`,
      `src/app/board/foundry-upload/upload.tsx`.
- [x] Consult the current official OpenAI plugin reference, ChatGPT UI page, extensions page, OpenAI MCP Extensions spec and
      the MCP Apps overview.
- [x] Name the unsupported interface instead of refusing a text presentation as if nothing had been sent:
      `readFoundryAttachment` now distinguishes a string from a missing file.
- [x] Say on the tool description which surface has which picker, and that a text path is refused.
- [x] Add `src/lib/board/__tests__/foundry-attachments.test.ts` and register it in `vitest.config.ts`.
- [x] Publish this candidate research record.

## Open, needing a host or a machine

- [ ] Run the desktop-web picker probe: `window.openai.selectFiles` present, the object received, the SHA-256 matched.
- [ ] Run the iPhone probe: the conversation attachment arriving as an object, the SHA-256 matched, or the named refusal.
- [ ] Decide whether the Council wants a widget that calls `selectFiles` at all. That is new surface, and the Architect's
      ruling is that a missing host capability earns a diagnostic, not speculative infrastructure.
- [ ] Watch issue #237 for a host fix before building around the 9.6% key-missing rate.
- [ ] Confirm whether a generated image can ever be published without the owner re-attaching it; today nothing documents it.

## Not attempted

- No new registry, no second store, no public URL, no widened host validation, no new permission, no deploy.
- No manual download or re-upload step, no base64 transcription, no clipboard transport.
