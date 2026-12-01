# Spec: Nook Asset Decomposition 001, the Record Book

Research: `nook-asset-decomposition-001-record-book` (Council records). Inherits `foundry-binary-inheritance-contract-v0-1` and
`design-bible-inheritance-contract-v0-1`. Player inspiration and aligned action: Wendell's work order (project thread cmsg_01Y9jo1XreKCFpgVe5y9A3pN6NNavZCABRUw9CDw3ooKVN).

## Scope
The Record Book only. By his B on nook-record-book-look-1 (2026-12-01) the closed form and open/close articulation are in scope. Coins, table, cushion, notebook functions and village integration are later experiments.

## Requirements
- FR-1 The book is callable on its own: `public/foundry/record-book/factory.js` `makeRecordBook({makeCanvas, placement})`.
- FR-2 Appearance is unchanged: geometry, colours, textures and the Nook's 1.35 scale and 0.55 tilt match the pre-extraction constructor exactly.
- FR-3 The Nook still builds its book from the factory; hit-box, placement, shelf, stand and page logic stay in `coin-table.js` and `iching/book.js`.
- FR-4 The same recipe renders in two contexts (Nook shelf placement, flat reading table) in a phone-playable page `/foundry/record-book/`.
- FR-5 A portable GLB with baked textures is exported and reloaded before it is claimed.
- FR-6 No production promotion, no reward mint, no new registry, queue or scheduler.

## Acceptance
Parity harness: 0 differing pixels and identical mesh signature versus the frozen original (`legacy.js`); vitest `record-book-factory.test.ts`;
GLB reload report; phone shots; `scripts/local/check.sh --build` green. Binary retrieval through the board is verified or its blocker recorded (see docs/DECOMPOSE_CREATION.md).
