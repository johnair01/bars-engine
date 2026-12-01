# Implementation plan

Use the current Council owner check for the page and OAuth write grants for MCP publication. Validate files by decoding the bytes, hash and verify the private content objects, then write an immutable association keyed by the research ID, original digest and submitted provenance. Search current board records via PostgreSQL full-text ranking. Expose evidence receipts and raw image reads through authenticated paths.
