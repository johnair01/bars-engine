# Plan
Base: PR 1159 (`agent/claude/first-tree-proof`, open, unmerged) plus the contract files from PR 1103's branch
(`src/lib/cultivation/contract/`), taken as a copy of that branch's files, unmerged. This branch therefore depends on
both; merge order is 1103, 1159, then this. No merge of either was made here.
Core and registry are plain ESM in `public/` so a static page and vitest import the same files (the First Tree pattern).
The move table is passed in, never copied; a test pins the registry's logic table to `bar-cultivation.json`.
