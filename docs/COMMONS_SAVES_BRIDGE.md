# Commons saves bridge

What a player proves and makes in a Commons exhibit is saved to their account through `/api/commons/saves`
(`src/lib/commons/player-saves.ts`). Live exhibit pages run sandboxed with no cookies, so they reach the account only
through the host page `/commons/play/<slug>`, which relays messages (`src/lib/commons/exhibit-bridge.ts`).

Saved with models that already existed: a proved practice is a private `CustomBar`; a talisman or crafted asset is an
`Asset` (type `talisman` or `crafted_asset`, `customBarId` = its source BAR); coins are `Vibulon` rows (source
`practice_proof`). The one new table, `proof_claims`, holds a unique (player, proof) key so the same proof saves and mints once.

Rules: only a tried proof with all four fields saves and mints; the server sets the count (3); a crafted item needs a BAR
the player proved and mints nothing; no read returns a proof's sentences.

The creator room (`character-creator-room-001`) keeps the player's character with `do: 'character'` and brings it back with
`do: 'character-read'` (`src/lib/commons/character-saves.ts`): one `Asset` of type `commons_character` per player, held by the
`proof_claims` key `character:self`. A shaped face is `recipe.head = { mode: 'composer', look }`; any page draws it with
`/foundry/composer/composer.js`.

## Exhibit side (paste into a live page)

```js
var pending = {};
window.addEventListener('message', function (e) {
  var d = e.data; if (!d || d.channel !== 'bars-host' || !pending[d.id]) return;
  pending[d.id](d); delete pending[d.id];
});
function barsSave(msg) { // msg: { do: 'proof'|'item'|'inventory'|'walk'|'character'|'character-read', ... }
  return new Promise(function (resolve) {
    var id = String(Date.now()) + Math.random().toString(36).slice(2);
    pending[id] = resolve;
    parent.postMessage(Object.assign({ channel: 'bars-exhibit', v: 1, id: id }, msg), '*');
    setTimeout(function () { if (pending[id]) { delete pending[id]; resolve({ ok: false, error: 'No host. Playing without saving.' }); } }, 8000);
  });
}
// After a tried proof: barsSave({ do: 'proof', practiceKey: 'bar-41', outcome: 'tried', fields: [a, b, c, d], practice: 'The Inner No', hexagram: 41 })
// At a workshop:       barsSave({ do: 'item', kind: 'talisman', title: '...', sourceBarId: <barId from the proof reply>, workshop: 'forge' })
```
