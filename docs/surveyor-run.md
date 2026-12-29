# Surveyor bounded run

The Surveyor reads the existing Council stores. It does not award vibeulons, claim work, change rank, or save a receipt by itself.

## Fixed fixture

Run `node --import tsx scripts/surveyor-fixture-run.ts`. Authorized MCP clients can request the same fixture with `whats_next({ surveyorFixture: true })`. Its fixed graph and move/award records produce a `surveyor-run-v1` JSON receipt. Validate that JSON with `backend.app.contracts.surveyor_coverage.SurveyorRunReceipt`. Compare its graph digest and cited IDs across clients. These are fixture IDs, never live awards.

## Authorized database run

On a worker with Council read access, run:

`node --import tsx scripts/surveyor-run.ts --ticket <ticket-id> --since <ISO-start> --until <ISO-end>`

The worker reads all board-edge pages up to its explicit page budget, saved move and award records within the window, the ticket's native next move, and the current `whats_next` queue. The edge snapshot is the supplied `until`; the move/award scan uses a BoardSave sequence high water at that time. The queue is current at read, not historical. `status: partial` exits 2 and names unread pages or failed sources. The receipt's `worldCoverage` remains `partial` even when its bounded graph and record sources finish. Run on a local database or an explicitly authorized read surface; do not point a development server at production.

The raw JSON can be saved through the existing authenticated Council `post_board_docs` record path after review. A persisted receipt must cite the exact source revision and window. A second authorized environment should run the same fixed fixture and bounded live window; compare source IDs, digest, unknowns, and any different current queue readings. Review belongs to Wendell or a non-builder agent with the review skill. Neither CI nor a fixture replay is a live Council acceptance receipt.

The dedicated edge probe is `node --import tsx scripts/surveyor-board-edge-coverage.ts`; it reports only `board_edges` coverage and never a world census.
