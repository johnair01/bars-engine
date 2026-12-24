# Plan: Friendcraft card CRM

1. Data: two player-owned tables, `FriendcraftPerson` and `FriendcraftPlay`, added by migration (`prisma migrate dev`; `db push` is forbidden). Check first whether the existing Between friend deck (`public/between/friendcraft/`, `src/lib/between/`) can hold them; its deck is a private doc and already keeps the player's words private.
2. Rules as a pure module with tests: the gate, the sort by relationship state, export and delete.
3. Server actions that call the module and scope every query to the signed-in player.
4. One page: roster, a person, the move cards, the copy button, the record-what-happened form.
5. Play test with one person before any second heading deck.

Risk: the record is about people who have never seen it. The showing test, per-person delete and the absence of scores are the limits this plan keeps.
