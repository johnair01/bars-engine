# Tasks: Council Gateway

## Build

- [x] T001 [claude] FR-001 Add `council:read` and the metadata entries.
- [x] T002 [claude] FR-002, FR-003 Grant on the consent page, in the code and in both tokens; fail closed.
- [x] T003 [claude] FR-004, FR-005 Filter `tools/list`; refuse non-read tools before any handler.
- [x] T004 [claude] FR-008 Tests (src/lib/mcp-oauth/__tests__/oauth.test.ts).

The 14 tools a read-only grant cannot call: post_rows, put_picture, post_board_docs, steer_ticket, close_ticket,
put_content, post_ticket, close_read, close_say, put_live_files, revert_live_file, remove_live_file, answer_look,
ask_look.

## Verify and ship

- [x] T005 [claude] `npx vitest run src/lib/mcp-oauth` passes.
- [ ] T006 [claude] `scripts/local/check.sh --build` green; mark the pull request ready and add `ship-next`.
- [ ] T007 [wendell] **Do:** register the connector (docs/CHATGPT_COUNCIL_GATEWAY.md), sign in as admin, press
  "Connect (read and write)".
  **Device:** ChatGPT on the web once, then iPhone · **Safe to stop after:** yes
- [ ] T008 [wendell] Test A to E, prompts in docs/CHATGPT_COUNCIL_GATEWAY.md. Test D (image to `put_picture`) is an
  open question: ChatGPT-made images likely reach the server only as a URL or base64 the model must pass; `put_picture`
  and `post_rows` accept an inline `data:image` already, so the smallest bridge may be none.
