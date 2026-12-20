# Asset Ratchet turn check (notebook copy)

Wendell, 2026-12-19, board row `asset-ratchet-rules-q-1`, answer B: "Notebook now". Every Kaggle concept sweep in
the Asset Ratchet checks its turn here on CPU before it spends GPU time. The board copy follows NPG-15
(`src/lib/board/move-rules.ts`) and must pass the same `fixtures/*.json`.

The five rules, each a refusal reason in `check_turn`:

1. **Builds on the floor.** A turn names its parent, the parent is the current floor, its `recipe_sha` matches, and
   the turn's base recipe is the floor recipe. Changes go in variants.
2. **One change per variant.** Exactly one recipe field changes; a change to a reference weight alone is refused;
   at least 8 distinct seeds.
3. **Pictures, not words.** References are BAR images by sha. A variant that changes prompt words names the BARs the
   words come from (`wording_from`). A variant keeps every reference the floor passed with.
4. **Comparison included.** A shown turn carries the sheet: reference crops, floor best, each variant's best.
5. **His read moves the floor.** `floor_to` needs a read turn with his own reading; a scorer or agent reading is
   refused.

Run the cases: `python3 -m pytest -q scripts/kaggle-ratchet`. Rebuild them: `python3 scripts/kaggle-ratchet/make_fixtures.py`.
The ledger in the fixtures is the real grove strand (sets 002 and 003 and his readings). The Mountain Passage crop
shas are synthetic until the crops are on the stills path.

In a notebook, paste `ratchet_turn.py` into the first cell and call `check_turn(ledger, turn)`; stop before stage 2
when it returns any reason.
