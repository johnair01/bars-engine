# Incorrect: compound emotions in the harvested mtgoa code

Marked incorrect 2026-11-28. Wendell: "Shame isn't water plus metal. Where did that come from? Shame isn't an emotional
alchemy emotion. Or rather all the dissatisfied states are the emotional experiences of shame." Then: "We need to mark
that code as incorrect and not to be used."

Emotional Alchemy has five channel emotions: Joy (Wood), Anger (Fire), Neutrality (Earth), Fear (Metal) and Sadness
(Water). It has no compound emotions. Shame is the felt experience of any channel's dissatisfied state, so it is never a
channel or a mix of channels. Grief is not a channel emotion either.

Do not use, import or copy:
- `COMPOUND_EMOTIONS` in `src/lib/ember-economy/harvest/mtgoa/data/channels.ts` (Betrayal = Water + Fire,
  Shame = Water + Metal). It was harvested in #572 and cites a "Core Architecture" doc that is not in the record.
- The `betrayed` and `ashamed` options in `src/lib/ember-economy/harvest/mtgoa/engine/intake/intakeMachine.ts`, which
  read from it, and the test line that pins them (`intake/__tests__/buildEncounter.test.ts:101`).

Nothing is deleted, and nothing outside `src/lib/ember-economy/harvest/mtgoa/` imports this code, so no live route uses
it. Removing it, and deciding how the intake should name shame, waits for Wendell.

Related lines not changed here, which a later pass should check against the same ruling:
- `src/lib/narrative-transformation/alchemyHints.ts:30` maps "ashamed", "shame" and "grief" to Sadness.
- `src/lib/narrative-transformation/lockDetection.ts:20` lists "shame" and "grief" among emotion words.
- The intake's Sadness option is labelled "Sad · grieving".
