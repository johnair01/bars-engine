# Archivist Workbench 001 — autonomous read-only research (spec)

Status: draft. No Council signature is implied. Ticket `cmx6oxztm01ngi0pdg3xafgty`.
Record: `council/research/foundry-archivist-workbench-001.md`. Strand: `remote-box-foundry`.
Inherits: `foundry-apprenticeship-contract-001`, `foundry-apprenticeship-evidence-006`,
`remote-box-autonomous-pickup-012`, `foundry-apprenticeship-semantic-004`, and the reconstructed installed worker
(`agent/chatgpt/foundry-inventory-001:tools/foundry/box/worker_baseline.py`, Bridge 006).

## The undertaking

ChatGPT posts one ticket with `post_ticket` (lanes `["calrunian"]`):

- title: `Foundry operation: archivist-001`
- brief: first line `foundry-op:archivist-001`, then the undertaking in ordinary words, at most 500 characters, with
  no record id. Acceptance wording: *Find existing research that would help Calrunian inhabitants rest naturally on a
  ledge or bench*.

The box's archivist worker claims it by id, runs the operation at the approved commit, and files the receipt as the
ticket's result. Nobody relays anything.

## Requirements

1. Discovery without a supplied id. The operation refuses an undertaking containing an id-shaped token (exit 2). It
   never follows an id found inside another record's body.
2. Reuse. Only the existing MCP tools `search_research`, `find_records`, `read_rows`, `list_research_references`
   (`ALLOWED_TOOLS`); no new store, endpoint or queue. The worker's only write is the queue's own done/failed move.
3. Bounded search. At most 8 subject terms, 24 `search_research` variants (all terms, each term, each pair), 12
   `find_records` pair checks, a pool of 48 records read whole, 8 candidates reported.
4. Deterministic selection first. Exclude the commission (six running words of the undertaking), the Foundry's own
   paperwork (strand `remote-box-foundry`), pointers to another pooled record, and non-research kinds. Rank by
   rarity-weighted term coverage of each record's title and first 800 characters. Select only at 1.25x the next record;
   otherwise abstain.
5. Model only when needed. On abstain, and only when `FOUNDRY_ARCHIVIST_MODEL` is set, one loopback Ollama call picks
   from the enumerated candidate ids or `none` under a JSON-schema enum. Temperature 0, seed 42, `num_ctx` 4096,
   `keep_alive` 0, skipped below 3 GiB free memory (Jitsi keeps its room). No tool authority; the executor validates the
   answer. No hosted or paid endpoint is reachable.
6. Source fidelity. The receipt keeps the record id, stored status, body SHA-256 and length, and each labeled passage
   as `[label, start, end, sha256-prefix]`, where the passage is exactly `body.slice(start, end)`.
7. Honest gaps. Draft is reported as not canon; references are listed, never claimed as inspected pixels; no proof is
   claimed that the record does not state.
8. Receipt. Canonical-JSON sealed (`receiptSha256`), compact enough for the queue's 2,000-character result, with code
   SHA-256, commit, call count, tools used, selector (`lexical` or `model-enum:<model>`) and model tokens.
9. Independent oracle (`archivist_oracle.mjs`) shares no code with the operation. Only it knows the expected record
   (`foundry-inheritance-001-sit-stand`). It checks seal, undertaking hash, no id in the undertaking, selection,
   direct search hit, body hash, every passage slice, draft-not-canon, tokens vs selector, ticket done and claimed by
   `box: `.

## Fail closed

Wrong title: never claimed. Brief without the operation line: released with hold. Checkout off the approved commit or
dirty: released with hold. Timeout or no receipt: released with hold, never retried blindly. Refused or store
unreadable: `failed` with the receipt.

## Known limits (not hidden)

- The worker reuses the broad Council credential (`COUNCIL_MENU_TOKEN`); no scoped read token exists yet.
- The legacy text worker (`scripts/box/calrunian_worker.py`) claims any calrunian ticket untargeted. If its timer is
  running it can take the archivist ticket first. Records say the Foundry worker displaced it; this is unverified.
- ChatGPT's installed plugin tool surface was reported to omit the search tools; whether it exposes `post_ticket` with
  `lanes` was not checked from this session.
- Lexical selection alone abstains on the acceptance wording (two records within 1.25x, the target second). The
  enum step on the box is what the acceptance run tests; llama3.2:3b chose correctly on a "ledge" fixture in
  `foundry-apprenticeship-semantic-004`, which is a human-relayed result, not a receipt.
