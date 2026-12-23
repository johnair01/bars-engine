# Plan

1. core.js v3: sessions recorded by the existing mutations, `endSession`, `takeDraft`, `threadFor`, `sessionSummary`,
   `pendingOf`, v2 to v3 migration. Quest drafts: `draftQuest`, `reviseQuest`, `campaignFor`, `proposalRowOf`.
2. cardcraft.js: Done for now, the preview, the list, the thread, the quest draft, resume, return to parent, onExit.
3. cardcraft.html: v3 key with one-way v2 copy, list on start, storyboard frames 8 to 12, `?adapter=echo`.
4. Tests: `src/lib/cultivation/__tests__/session-thread.test.ts`; phone playthrough `tools/foundry/cardcraft002_shots.mjs`.
5. Isolated preview in the board's live files as `cultivation-cardcraft-002`; the 001 files are not touched.
