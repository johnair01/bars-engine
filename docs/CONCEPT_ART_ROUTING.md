# Concept art goes to a lane that can draw it, and bounces become steers or quests

Wendell, 2026-12-07: "Claude lane doesn't have an image model so any ticket that needs concept art like environments and
character can't START there and would need to get decomposed to at least 2 tickets." 2026-12-10: "Make sure we're pulling
our references from our character bible before generating new things." 2026-12-12: "What do we need to automate those
threads that need concept art? To lanes that have an image model." and "Let's find a way for those bounces to be steers or
breakdowns into smaller parts they can actually work using the basic moves and the campaign and quest model."

Code: `src/lib/work/concept-art.ts`, `src/lib/work/bounce.ts`, wired in `queue.ts`, `chat-ticket.ts`, `chatgpt-lane.ts` and the MCP route.

## Concept art

| Piece | What it does |
| --- | --- |
| Capability tag | `basis.needs: ["image"]`. A ticket with it starts only in a lane in `IMAGE_LANES` (`chatgpt`). `post_ticket` takes `needs`; a title that names concept art, key art, a character sheet or style frames is read the same way (`needsImage`), and `needs: []` overrides the reader. |
| Placement | `pushTicket` puts such a ticket in the chatgpt lane whatever lane the poster named, and keeps the named lane on `basis.routedToImageLane`. |
| Claim refusal | The claim SQL skips a ready ticket tagged `image` in any other lane, and `rehomeImageNeeds` moves a ready untagged one whose title reads as a drawing, before that lane claims. |
| Auto-split | `post_ticket` with `build`: the brief becomes a concept ticket (chatgpt), and `build` becomes a held ticket blocked on it. `steer_ticket` to `split` does the same for a ticket that exists. |
| Build gate | A build with `conceptRequired` cannot be unheld, claimed or steered to a lane without a picture list on `basis.concept` (the claim SQL checks it too). |
| Evidence | `chatgpt_complete` on an image ticket needs a summary and `evidence.pictures`: ids put_picture returned, each read back from the store. It asks for no commit. Finishing it writes the pictures onto the build. `close_ticket` takes `pictures` for a concept drawn some other way. |
| Approval | Default `gate: "look"`: the build waits for his approval of the pictures (unhold). `gate: "auto"` readies it as soon as the pictures exist. |
| References first | The concept ticket's brief tells the image lane to pull the Art Bible and store pictures first and to draw only what is missing. |

Tripo Studio is not an image lane: it has no text-to-image (it makes side views from a picture that exists).

## Bounces

A bounce is `auto-held: claimed 3 times and released without a result (last: <why>)`. `classifyBounce` reads the why:

| Kind | Move |
| --- | --- |
| needs-image | `split`: concept ticket in the chatgpt lane, this ticket the build |
| too-large, no-contract, missing-input, prerequisite, session-ended, other | `breakdown`: a campaign of five quests |
| box-only | steer to calrunian |
| waits-on-ship, waits-on-his-answer | wait; nothing a lane does fixes it |
| his-step | his step (a phone, a sign-in, a credential); report it, do not retry |
| stale | check and close |

`steer_ticket` with `breakdown` makes the five quests; with `unbounce` it reads the reason and makes the move above.
The quests are the basic moves in order: Wake Up (cheapest research, name the holes), Open Up (the done line, the repo and
files, the one slice), Clean Up (clear the named blocker), Grow Up (build the slice, test it locally), Show Up (a look, a
draft pull request, the live page; say what was not checked). The first is ready, each next is held until the one before is
done, and Show Up done closes the parent. Each brief says: consult the MCP first, a hole is a ticket, not-done is a ticket
with a remediation plan, a picture needed goes to the image lane.

## Audio

Same tag, `needs: ["audio"]`, and a list `AUDIO_LANES` beside `IMAGE_LANES`. It is `['claude']` since 2026-12-13: the Claude worker
session carries the Higgsfield connector, and `models_explore type audio` lists voice (`seed_audio`, `text2speech_v2`,
`elevenlabs_v4`), music (`elevenlabs_music_v2_5`, `sonilo_music`) and sound effects (`mirelo_text_to_audio`). A ticket that
makes sound (music, voiceover, narration) is placed in the claude lane and no other lane can claim it. Cost: voice models
(`seed_audio`, `text2speech_v2`) are on the unlimited plan until 2026-12-13 11:14 UTC; music models are not, so a worker passes
`max_credits` and holds with the price rather than spend past it. Not yet run: a real generation from a worker routine session
(this session's tool list shows the connector; no audio was generated). With the list emptied again, a ticket that needs audio
rests held with `needs-audio: no lane has an audio model yet`.
