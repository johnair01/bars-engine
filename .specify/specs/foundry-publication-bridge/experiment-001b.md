# Foundry Inheritance Experiment 001B

The deployed board returned the published semantic draft with ID `foundry-inheritance-001-sit-stand`.
The uploaded `Foundry_Inheritance_001B_original_references.zip` supplied the two PNGs and a source manifest.
The extracted entries matched the manifest's SHA-256 values, byte counts, and PNG dimensions of 1536 × 1024.

| Reference | Source generation ID | Bytes | Verified SHA-256 |
| --- | --- | ---: | --- |
| Stand, sit, rise and kneeling | 217b30d7-df2b-4cc2-8879-5970686668d0 | 2,569,108 | `3e6e2cc3b795e5e33c35b9e306610c4cfc0a740811093e01a9c954fa4beac9ad` |
| Bench, ledge and platform anchors | d65910e3-454c-4aa3-8d2d-635710445cb5 | 2,718,262 | `2ec5b9eb9d53e24adde858f39b541c73f942d689a1a77c59047d2c15be2b4663` |

## Inline inspection before publication

The user supplied two inline images matching the draft descriptions. The first shows two body proportions through bench descent, seated hold and rise, with pelvis and foot markers, plus floor kneeling sequences. The second uses approach arrows, contact markers and clearance volumes across a bench, a ledge and a raised meditation platform.

The earlier inline renderings established visual correspondence. The subsequent ZIP supplied the original bytes. The production Foundry upload endpoint returned HTTP 404, so live publication and independent MCP inspection remain pending.

A local test ran the exact extracted PNGs through the bridge with the manifest hashes supplied as expected hashes. The read-back bytes matched each original, and both receipts reported identical original and published hashes and an empty transformation history. The test used an in-memory Council store.

## Acceptance procedure

1. Recover the original PNG byte streams and hash them at the source. Publish each as a visual reference with its generation ID, expected SHA-256 and originating deliberation. Both should fit without transformation.
2. Read both original hashes from publication receipts. Verify the hashes of the returned MCP image blocks against the hashes measured at the source.
3. Give a fresh AI session with read access just this query: “Find the research on how a character approaches a bench or sits on the floor in meditation, then gets back up.” Give it no record IDs, picture hashes, links or originating conversation.
4. Require the receiving session to report the discovered record, inspect both original images through MCP and cite an observation from each. Ask it to explain the motion intent, distinguish requirements from hypotheses and propose a small playable proof with no production changes.
5. Record the fresh session's evidence on the Council Board. The bulk preservation workflow waits for this gate.
