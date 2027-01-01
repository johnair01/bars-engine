# Agent player playtest contract

The player and the agent must encounter the same offer, submit the same action to the same state engine, and receive
the same native receipt. A Board write can describe a defect or authorize repair; it cannot impersonate play.

## Check out an actor

1. Check out one disposable account through the Board owner's full-scope OAuth `checkout_test_player` tool, or in a
   named test environment through `POST /api/wa/test-accounts` with the existing WorkAdventure Admin API credential.
   The Council tool returns no password. Production use requires explicit test scope and normal test data containment.
   Keep the one-use `signInUrl` and any password out of logs and Board records.
   After a deployment adds the Council tool, refresh the connector's tool list before declaring it absent. The server's
   tool-list hash changes with the release; an older conversation may still hold the previous list.
2. In a fresh browser context, visit that `signInUrl` once. It expires after five minutes and signs the test player in
   for two hours. The sign-in route rotates the password, so the link cannot be replayed.
3. From **that browser context**, open `GET /api/wa/test-accounts/checkout`. Require `ok: true` and retain its
   `playerId` with the test run. A 401 or 403 means no checkout. This endpoint never supplies items or moves the actor.
4. Enter the intended scene through its player entrance and record the scene URL. Walk to the desired interaction.
   Read the offered actions and current state; submit only an offer that the scene presents, with its current digest
   and any required position, inventory and plot custody. Capture the native response and read the next state.

## Recheck out the same retained actor

For an authorized multi-day playtest, retain the disposable account while its game rows are still required. Before a
later run, call the Board owner's full-scope OAuth `recheckout_test_player({ email, playerId })` with the **exact**
email and player ID from the previous checkout receipt. Do not ask a real player for credentials, mint a replacement
actor, or delete the retained account. The server checks one exact generated test account and invite, records an audit
entry, rotates the old password hash, and issues a five-minute, one-use link. Prior unused links become invalid; an
existing browser session is not renewed by this operation. No inventory, world, player or story rows are changed.
An incorrect or stale identity, a non-owner grant, or an identity race refuses without a link.

Open the new link in a fresh browser context, again visit `GET /api/wa/test-accounts/checkout`, and require its
`playerId` and email to match the prior receipt. Save a new timestamped checkout receipt (not its link or session
cookie) and read the retained native game state before continuing the offered action. A same-actor checkout is an
identity result, not a plant, till, harvest or other play result. Keep prior and resumed play evidence together: set `checkout.mode: "recheckout"` and attach the original
`previousCheckout` receipt (same email, playerId and environment, earlier timestamp) to the evidence envelope.
The checker refuses a mismatch. Beyond this structural gate, retain native before/after source, plot and inventory
readbacks; the reviewer must verify those retained identities before crediting resumed cultivation.

## When the page needs a graphics card

Most agent browsers have none, and some phones lose theirs. The live server handles it: `src/lib/live/no-card.ts` goes first
in every live HTML page. When the browser has no card, it points the page's import map at
`/live/no-graphics-card-001/three.js`, which draws on the processor. The world, its rules and its people are unchanged. Shadows,
shine and bump are left out, and so is any colour a page makes only in its own shader, so judge looks on a phone.

- Open the live page at its own address and play it. There is nothing to turn on.
- To see the errors a page meets, open `/live/no-graphics-card-001/candidate/open.html?page=<game>/<file>.html`. A page that must
  be signed in, like the homestead, opens at its own address instead.
- To ask what is at a point of the picture and how the scene is lit, add `#ask=0,-0.5` to the page's address and wait 20 seconds.
- The village takes up to 50 seconds to open this way, and a bench can take 10 or more. Wait for the text you expect before you
  call something stuck.
- When a surface comes out wrong, fix `three.js` in that folder. Every page gets the fix at once.

## Play the newcomer connection, with no browser

`play_as_test_player` (owner OAuth only) calls one board tool as a checked-out `wa-test` player under the newcomer
grant: `{ email, tool, args }`. A tool that grant does not reach answers `refused: true` and does not run, so an agent
sees what a newcomer's own MCP connection would see (whoami, orientation_status, orientation_walk). This tests the
newcomer's agent path. It is not browser play: the scene walk above still needs the sign-in link and its evidence.

## Evidence boundary

Keep an attempt record with test `playerId`, environment, scene URL, timestamps, screenshot at the boundary,
observed offer and digest, submitted action, native receipt or refusal, and the next state. Omit all secrets. Record
loading frames as observations. Wait for a ready/error signal or record the bounded timeout before naming a stable
failure. A source inspection, direct reducer call, Council write, or admin grant is development evidence; it does not
prove a character walked, acquired an item, planted a BAR, or cleared a weed.

Before a qualification claim, run `node scripts/check-player-playtest-evidence.mjs <attempt.json>`. This checks the
evidence envelope, actor consistency, offer/digest/action pairing, receipt and screenshot paths. It cannot certify
that a screenshot or receipt is genuine; reviewers must inspect the native receipt and browser capture. An incomplete
attempt is a valid blocker record, but it is never a successful play qualification.

Example evidence envelope (the screenshot must exist on disk; no secrets in this file):

```json
{
  "checkout": { "playerId": "player-id", "email": "wa-test-abcdef@test.invalid", "environment": "staging", "at": "2026-12-29T22:00:00Z" },
  "sceneUrl": "https://example.test/commons",
  "screenshot": "./captures/at-the-door.png",
  "observedAt": "2026-12-29T22:01:00Z",
  "sceneState": "ready",
  "offer": { "digest": "native-state-digest", "actions": ["walk-to-homestead"] },
  "action": { "id": "walk-to-homestead", "digest": "native-state-digest" },
  "receipt": { "playerId": "player-id", "action": "walk-to-homestead", "nextState": "at-homestead-door" }
}
```

If the game offers no route from the character's current state, stop there, keep the refusal/screenshot, and mark a
weed naming the missing player action. Developers may repair that seam outside the game, then repeat the test with a
new disposable player (or the same retained disposable actor when the test contract requires its prior state). Do not advance the character's story through a privileged tool to hide the gap.

## Release

Use the Board owner's `release_test_player` tool or `DELETE /api/wa/test-accounts` with the specific disposable email after the evidence is saved. Both only accept
`wa-test-<hex>@test.invalid`. A 409 means the actor owns rows the deletion route cannot clear; record the obstruction
and retain the account for a deliberate cleanup. The age-based sweeper is a separate bounded operation. Never delete
another player's account to make a test pass.
