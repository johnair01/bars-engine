# Lane access card — read-only, beside the Kaggle quota card

On the Council Board: the card row `kaggle-lane-access-card` (positions, backfill, deck Kaggle, held by the
Regent) sits beside `kaggle-quota-card` in the Kaggle deck and draws on
https://bars-engine.vercel.app/board/council in the board's own card style. Its front carries the verdict
and the remediation for this lane ("Wendell can see YES: this lane signed in through the board as
test-admin, so its credential can use the Kaggle channel from the shared access receipt alone", then
"Keep this lane signed in through the board as test-admin, so the Kaggle channel answers from the shared
access receipt alone"); its inside carries the four calls, the exact board sign-in command beside them, the
card's live page address and the shared access receipt as its source, with the read receipt, the Standard and
the Acceptance. The inside is where agent words belong: beside the four calls it names the sign-in command for
the lanes that sign in through the board as `scripts/board/board_oauth.py signin --lane` for claude, freebuff,
deepai, zo and calrunian (this lane and the two OAuth connectors sign in as the steward player, so they need
none), and beside them the live page address
https://bars-engine.vercel.app/live/lane-access-card/index.html so a reader on the board can open the live card
with the lane switch; no token is shown. The front stays plain (no paths, function names or ids; one recommended
move; `missing` null) and the card passes the board's card check.

On the Council Board the revised quota card is the row `kaggle-quota-card-003` (positions, backfill, deck
Kaggle, held by the Regent, ordered ahead of the lane access card so the deck draws it): it shows the latest
saved read — 105,968 GPU seconds left of 108,000 (2,032 used, 0 reserved), 72,000 TPU seconds left, read at
03:23 on 19 December, quota refreshing on 26 December — and keeps the refused-read line and steward fix in
its inside. The earlier row `kaggle-quota-card` keeps the 01:07 figure in the store; the board page's deck
now draws the revised card.

Open: https://bars-engine.vercel.app/live/lane-access-card/index.html (live mockup, lane switch and live lamp).
Repo copy with the phone screenshots: `docs/lane-access-card/index.html` and `docs/lane-access-card/*.jpg`.

Kit: the same two files are kept in the game's kit — `lane-access-card/index.html` and
`lane-access-card/GUIDE.md` — so another agent or person can extend the mockup beside the live version. Kit files
are never served at `/live`; the live files stay the ones served, the kit holds no secret and nothing new runs from
it.

Served mockup: the live page `lane-access-card/index.html` is sha
`c05ac71e5ffb1a1b922307c62040de47acf0b3c9f129ea5c5a7febae31af60e6` (22,868 bytes, published 19 December).
The kit's `lane-access-card/index.html` holds those same bytes, so a person extending it can compare
the sha the live file answers with their copy to tell whether it is current. Whenever the mockup or this guide
changes in the kit, this line is written again with the live page's sha, so it always names the bytes being
served. The kit holds no secret and nothing new runs from it.

Served sha history: every replacement of the mockup or this guide in the kit is written here with the served sha
it replaced and the new one, newest first, so a person can line the kit copy up with an older live version.
The served mockup line above always names the newest.

| Replaced (old served sha) | New served sha | Bytes | When (UTC) | What changed |
| --- | --- | --- | --- | --- |
| `4c4eaedabe91de8016b5ed69b7d6d4d1b38a65ec4b8fa4e81950c6205f9c1f36` | `c05ac71e5ffb1a1b922307c62040de47acf0b3c9f129ea5c5a7febae31af60e6` | 22,868 | 18:42:00 on 19 Dec | Send the sign-in as a lane ticket button |
| `5295356167f1b7a5519af5ec3ffe2184a5c5966b6c1543b387bc9dc75b2a431b` | `4c4eaedabe91de8016b5ed69b7d6d4d1b38a65ec4b8fa4e81950c6205f9c1f36` | 21,777 | 18:14:00 on 19 Dec | Tripo channel section beside the Kaggle channel |
| `821edcccd30b6fcfcb49bdcb47c52b1e29dc8f6aa2839a88a302fb55e84cd205` | `5295356167f1b7a5519af5ec3ffe2184a5c5966b6c1543b387bc9dc75b2a431b` | 18,290 | 07:34:06 on 19 Dec | QR code of the live page address under the Share button |
| `36a611134c790ba78d797116f959d4dcea8b57c628f58483dda18dc29283afaa` | `821edcccd30b6fcfcb49bdcb47c52b1e29dc8f6aa2839a88a302fb55e84cd205` | 15,968 | 07:28:05 on 19 Dec | Share button copies the live page address |
| `23beab4f84a68729d9388614cfbc442eba1438c573129f107bf983a2d803abf0` | `36a611134c790ba78d797116f959d4dcea8b57c628f58483dda18dc29283afaa` | 15,143 | 07:01:24 on 19 Dec | lamp re-read every 30 seconds and on return to view |
| `4f16b25d4c7b17b188bf49e7e85e2396aef16442b9b5cca3cf553802c608b6f0` | `23beab4f84a68729d9388614cfbc442eba1438c573129f107bf983a2d803abf0` | 14,644 | 06:58:07 on 19 Dec | Copy sign-in command button |
| `a15f16b4602a13dd80c03a9cfd6957679222d3cca11113092a9607dfb9ca0fdf` | `4f16b25d4c7b17b188bf49e7e85e2396aef16442b9b5cca3cf553802c608b6f0` | 12,156 | 06:30:36 on 19 Dec | live lamp read from the work lane queue |
| `84babd9206b5642e0bc64c86146d1f4f73a80b67ddd24f9c1f7da66de29f2df8` | `a15f16b4602a13dd80c03a9cfd6957679222d3cca11113092a9607dfb9ca0fdf` | 11,078 | 06:16:30 on 19 Dec | ChatGPT and Claude Team connector lanes |
| — | `84babd9206b5642e0bc64c86146d1f4f73a80b67ddd24f9c1f7da66de29f2df8` | 9,690 | 06:12:43 on 19 Dec | first mockup (verdict, refusal, remediation, four calls) |

The kit's own guide was replaced with shas `8703dca9…` (10,083 bytes), then `ba9a3f74…` (10,977), then
`3d08b866…` (11,495), then `e4061464…` (12,151). To line the kit copy up with an older live version: find
that version's sha here (or in the live file's history), revert the kit file to that sha where the kit history
holds it, or put that version's bytes back in the kit; then write the change here as a new line. The live files
stay the ones served, and the kit holds no secret.

Share the card: every lane's card shows the live page address in a monospace line, "Live page address", with a
44px gold Share button under it; it copies https://bars-engine.vercel.app/live/lane-access-card/index.html
through the same clipboard path and textarea fallback as the sign-in command, then says "Copied — send it to
your steward." or, in gold, "Copy was blocked here — select the address above and copy it." Nothing runs from
the card, the refusal and remediation stay named on it, and no token is shown or stored.

QR code: under the Share button every lane's card shows a small gold QR code of the live page address (deep
green modules on a gold plate, 140px, with a four-module quiet zone and the label "QR code for the card's live
page address"). It is a plain SVG drawn from the card's own module table, no image or script is fetched and
nothing runs from it; the refusal and remediation stay named and no token is shown or stored. The code was
checked by decoding the drawn SVG back to https://bars-engine.vercel.app/live/lane-access-card/index.html.

What it is: a phone card in the Council Board's dark green and gold style that tells the lane reading it
whether its credential can use the Kaggle channel from the shared access receipt alone. It is read-only: no
token field, no token value, no notebook and no quota spent. Each lane button at the top is 44px or more.

The lamp (lit or dark) and the ready count are read live from the work lane queue, `GET /api/work/lanes`, every
time the card is drawn: a lane that went dark or came back says so as it is now, not as the receipt's snapshot.
While a lane's card stays open the read comes again every 30 seconds, and at once when the page comes back into
view (`visibilitychange` to visible), so the lamp stays fresh without tapping the lane again. The timer stops when
the card is on a lane with no queue lamp (this lane), and it never runs while a non-queue lane is shown. A refresh
keeps the last lamp line until the new read lands instead of flashing "Reading…"; when it cannot be read it says
"This lane's lamp could not be read just now", in gold, never a guess. The read is anonymous (no credential, no
token, `credentials: 'omit'`), read-only and spends nothing. The verdict, refusal and remediation still come from
the shared access receipt alone, and a lane's lamp does not change its grant. This lane (Freemilk) is not in the work
lane queue, so it keeps its credential line and has no lamp.

Copy the sign-in command: the lanes that sign in through the board (Claude worker, Freebuff, DeepAI, Zo,
Calrunian) show that lane's exact command in a monospace line, "Board sign-in command", with a 44px gold Copy
button under it:

- Claude worker — `scripts/board/board_oauth.py signin --lane claude`
- Freebuff — `scripts/board/board_oauth.py signin --lane freebuff`
- DeepAI — `scripts/board/board_oauth.py signin --lane deepai`
- Zo — `scripts/board/board_oauth.py signin --lane zo`
- Calrunian — `scripts/board/board_oauth.py signin --lane calrunian`

The button copies that command through the clipboard, and falls back to selecting a textarea and copying it where
the clipboard is blocked; it then says "Copied — paste it in the steward's browser." or, in gold, "Copy was blocked
here — select the command above and copy it." Nothing runs from the card, the command runs only in the steward's
browser, the refusal and remediation stay named on the card, and no token is shown or stored. This lane and the
two OAuth connector lanes need no board sign-in, so they show no Copy button.

The shared access receipt (board record `living-engine-kaggle-shared-access-receipt-001`,
`council/research/living-engine-kaggle-shared-access-receipt-001.md`) is the whole source. What it says
the card shows, lane by lane:

| Lane | Credential | Verdict | Refusal / still needed | Remediation |
| --- | --- | --- | --- | --- |
| This lane — Freemilk | OAuth session as player test-admin, scope council, read and write | YES | none | Signed in through the board's OAuth as test-admin, this lane can use the Kaggle channel from the receipt alone |
| ChatGPT connector | OAuth connector as player test-admin (the same steward player, so the grant passes) | YES | none; still needed: a connector metadata refresh before `kaggle_profile` appears in its tools list (the quota call opened after the 01:00 enable) | Refresh the connector's metadata so `kaggle_profile` joins its tools list; no new sign-in needed |
| Claude Team connector | OAuth connector as player test-admin (the same steward player, so the grant passes) | YES | none; still needed: a connector metadata refresh; the Kaggle tools are in its tools list only when the connector's metadata carries them, `kaggle_profile` included | Refresh the connector's metadata so `kaggle_profile` joins its tools list; the grant and runtime profile are the steward's, no new sign-in needed |
| Claude worker | Lane token `WORK_TOKEN_CLAUDE` | Sign in through the board | `not_oauth` — the lane token names no player | Sign in through the board as test-admin, then `proxy --lane claude` as a stdio MCP server; an unattended run has no browser for its own OAuth |
| Freebuff | Lane token `WORK_TOKEN_FREEBUFF` | Sign in through the board | `not_oauth` — the lane token names no player | `scripts/board/board_oauth.py signin --lane freebuff` in the steward's browser, export its two values, then `proxy --lane freebuff` as a stdio MCP server |
| DeepAI | Lane token `WORK_TOKEN_DEEPAI` (dark at the receipt write; the live lamp decides now) | Sign in through the board | `not_oauth` — the lane token names no player | When the lamp is lit, sign in through the board as test-admin, then `proxy --lane deepai`, or use the token in a shell step if it takes a stdio server |
| Zo | Lane token `WORK_TOKEN_ZO` | Sign in through the board | `not_oauth` — the lane token names no player | Zo has a shell: `scripts/board/board_oauth.py signin --lane zo` in the steward's browser, or `proxy --lane zo` as a stdio MCP server from its shell |
| Calrunian | Council token (`COUNCIL_MENU_TOKEN` acts in the lane) | Sign in through the board | `not_oauth` — a council token names no player | Calrunian has a shell: `from board_oauth import access_token` on the box after the lane sign-in as test-admin |

The small "What this lane can do" list is the receipt's four calls, in order: `whoami`,
`capability_view`, `kaggle_profile`, `kaggle_call_tool` (the live quota read). The refusal is drawn in
gold, never red; it names the authorized fix and holds no credential. The two OAuth connector lanes show the
same gold note box for the connector metadata refresh still needed before `kaggle_profile` appears in their
tools list; neither is reached by a lane token sign-in and neither shows a token value.

Tripo channel: beside the Kaggle channel every lane's card shows a read-only Tripo section, drawn from the
campaign-disciplined orchestration record (`council/research/living-engine-campaign-disciplined-orchestration-wake-001.md`)
and the shared Tripo pilot handoff (`council/research/shared-tripo-capability-deft-pilot-001.md`). It names the state in a
gold badge, "Unverified": historical Tripo assets exist and a pilot handoff was published on 7 December 2026, while
provider authorization, submission and asset custody are unverified. It then names the authorized next step for this lane:
the board sign-in command shown above for the lanes that use it, then the steward's Tripo provider authorization and the
first proof (one campaign-required asset, its reference, its baseline, an authorized provider receipt and the custody
record). The section is read-only, shows no Tripo token, asks for none and spends nothing; the Kaggle verdict still comes
from the shared access receipt alone. The next-step line follows the lane's credential path: this lane and the two OAuth
connectors sign in as the steward player test-admin, so their line starts from the steward's provider authorization; the
lanes that sign in through the board see their sign-in command named first, and Zo and Calrunian see their shell sign-in
named first.

Send the sign-in: the lanes that sign in through the board (Claude worker, Freebuff, DeepAI, Zo, Calrunian) show a
44px gold button, "Send the sign-in as a lane ticket", under the Copy button. Pressing it sends that lane's board sign-in
as one work ticket in that lane's queue (`POST /api/work/lane-sign-in`, body `{lane}`): the ticket names its goal (sign in
through the board as test-admin), the shared access receipt and this guide as its files, and the exact sign-in command. The
ticket's key names only the lane, so a press is deterministic and one per lane: a second press says "One ticket for this
lane already waits in its queue." The lane's own claim picks the ticket up. Nothing runs from the card, and no token is shown
or stored. The route answers with `Access-Control-Allow-Origin: *` (a lane name, a state and whether the ticket is new only),
since the live card is a sandboxed page. This lane (Freemilk) and the two OAuth connector lanes show no Send button, since
they have no board sign-in. `src/lib/work/lane-sign-in.ts` builds the ticket and `src/app/api/work/lane-sign-in/route.ts`
posts it through `pushTicket`.

Source: the shared access receipt alone for the verdict, the refusal and the remediation (its sections 3 and 4);
the lamp and the ready count are read live from the work lane queue. A lane's lamp, heartbeat or ready count
does not change its grant — the channel check is per credential.

The live card reads the queue from a sandboxed document (opaque origin), so the lane route answers with
`Access-Control-Allow-Origin: *` (counts only, no token). `src/app/api/work/lanes/route.ts` carries that header;
until it is deployed the live card says the lamp could not be read just now, and the repo copy opened from disk
(no lane route) says the same.

Screenshots (phone viewport, 402×874):

- `lane-access-card-this-lane-yes-phone.jpg` — OAuth as test-admin: YES
- `lane-access-card-chatgpt-connector-phone.jpg` — ChatGPT connector: YES, metadata refresh still needed
- `lane-access-card-claude-team-connector-phone.jpg` — Claude Team connector: YES, metadata refresh still needed
- `lane-access-card-freebuff-not-oauth-phone.jpg` — lane token: not_oauth with the sign-in fix
- `lane-access-card-deepai-dark-phone.jpg` — dark lane says so
- `lane-access-card-zo-shell-sign-in-phone.jpg` — Zo names its shell sign-in path
- `lane-access-card-calrunian-shell-sign-in-phone.jpg` — Calrunian names its shell sign-in path
- `lane-access-card-claude-worker-not-oauth-phone.jpg` — the unattended Claude worker lane token
- `lane-access-card-freebuff-lamp-read-phone.jpg` — the live lamp read for Freebuff (shown before the lane route's CORS header deployed)
- `lane-access-card-deepai-lamp-read-phone.jpg` — the live lamp read for DeepAI
- `lane-access-card-chatgpt-connector-lamp-read-phone.jpg` — the live lamp read for the ChatGPT connector
- `board-lane-access-card-front-phone.jpg` — the board card's front in the Kaggle deck (verdict YES and remediation)
- `board-lane-access-card-inside-phone.jpg` — the board card's inside (read receipt, the four calls, the shared access receipt)
- `lane-access-card-freebuff-copy-command-phone.jpg` — Freebuff with the Copy sign-in command button after the copy
- `lane-access-card-freebuff-share-qr-phone.jpg` — Freebuff with the Share button and the gold QR code under it
- `lane-access-card-freebuff-tripo-channel-phone.jpg` — the Freebuff lane's Tripo channel section, with the Unverified badge, the state sentence and the next step that names the board sign-in command
- `lane-access-card-this-lane-tripo-channel-phone.jpg` — this lane's Tripo channel section, with the OAuth next step that starts from the steward's Tripo provider authorization
- `lane-access-card-freebuff-send-ticket-phone.jpg` — Freebuff with the Send the sign-in as a lane ticket button, after a press the route has not yet answered

No credential, token value or secret is in this card, its mockup or this guide.
