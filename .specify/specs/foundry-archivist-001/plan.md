# Plan

- `tools/foundry/ops/archivist.mjs` — the operation (Node 20+, no dependencies; pure functions tested offline).
- `tools/foundry/ops/archivist_oracle.mjs` — the independent oracle.
- `tools/foundry/box/archivist_worker.py` — the second Foundry worker, modelled on the installed routing-001 worker
  (exact-title filter, claim by id, brief line check, pinned clean checkout, fixed entry, release-with-hold on error).
- `tools/foundry/box/systemd/foundry-archivist.{service,timer}` and `install_archivist.sh` — the operator's install at
  one approved commit, beside `foundry-worker.*`, which it never edits.
- Tests: `node --test tools/foundry/ops/__tests__/archivist.test.mjs`; `python3 -m unittest tools/foundry/box/test_archivist_worker.py`.

Why a separate worker and not an edit of the installed one: the installed source is reconstructed and not
byte-identical (Bridge 006), so patching it blind would risk the proven routing-001 path.
