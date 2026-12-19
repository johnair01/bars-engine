# Operational recipes v1 — one key at the Council, recipes composed from chat

Inherit box-execution-gateway-001, calrunian-commons-chat-terminal-ruling-006, host-inspect-v1, calrunian-terminal-recipe-grammar-010 (the `executable-terminal-bar-v1-candidate` schema), calrunian-commons-operational-quest-composition-001, execution-lane-credential-lifecycle-001, and Council records calrunian-independent-access-server-witness-036, -one-key-open-037 and -compose-038. Quest ticket cmxli6a7s0luk2oehftq70upy. Status: the Box dispatcher (`tools/foundry/box/ops_dispatch.py`, 9 unit tests) is written. The Council side, the enroll tool and the bootstrap paste are still to build. Nothing is installed or granted.

## The ask

Wendell, 2026-12-13: "take a larger view and see what the most deft move is to unblocking ourselves on getting SSH access to the box from all environments through the MCP", then "We'd also need one that can compose new recipes".

## What the record shows

- Every earlier attempt put a Box identity inside an agent environment. Claude cloud lost custody of its key, Freebuff had no key, Codex had no DNS, ChatGPT had no SSH client.
- Every environment holds an authenticated Council MCP connection.
- The Council server already reaches the Box in production: `greybox_*` tools forward to the instrument service behind Traefik (record 037).
- host-inspect-v1 runs inside the broker, so it cannot report on a broker that is down.
- The broker exits on any server error during a claim (record 036).

## Design

1. **One SSH client.** The Council server is the only SSH client. It connects to the Box's SSH daemon with the host key pinned, sends one recipe as JSON on stdin, reads one JSON result, and closes. The SSH daemon keeps answering when the broker, Docker or Traefik is down.
2. **One key, born where it lives.** `box_ops_enroll` makes an Ed25519 key pair inside the Council server, stores the private half encrypted in Postgres under a server-only secret, and returns the public half and its fingerprint. No agent session and no person handles the private half. This follows credential-lifecycle-001: generate where the key is used, share the public half only. Enrolling again makes a new key; the old `authorized_keys` line is removed on the Box.
3. **One restricted account.** Box account `council-ops`, no password, no shell use. Its `authorized_keys` line carries `restrict` and a forced command, the root-owned dispatcher. The dispatcher ignores any command the client sends.
4. **Primitives live on the Box.** The dispatcher holds a fixed catalog of typed primitives. Each primitive validates its own arguments against allowlists the dispatcher holds. The dispatcher runs only its own primitives, with arguments it has checked.
   - Read: `unit.show` (allowlisted unit, fixed properties: LoadState, ActiveState, SubState, Result, ExecMainStatus, NRestarts), `unit.failure_class` (matches the unit's last journal lines against fixed patterns and returns only the class name), `dir.count` (allowlisted directory, count of `*.json`), `host.resources`.
   - Change: `unit.reset_failed`, `unit.start`, `unit.restart` (allowlisted units). Each change primitive has exactly one sudoers line.
5. **Recipes live at the Council.** A recipe is an `executable-terminal-bar-v1` document: intent, target, ordered steps (primitive plus arguments), limits, and a sha256 of its canonical JSON. Seed recipes: `broker-status` (read) and `broker-recover` (reset-failed, start, then status).
6. **Composing a recipe from chat.** `box_ops_compose(need, steps)` checks every step against the catalog the Box reports, stores the recipe as a candidate record with its hash, and answers its class.
   - A recipe made only of read primitives runs at once. The account can do nothing else with them.
   - A recipe holding any change primitive waits for Wendell's yes on that exact hash, asked on the Council Board. The yes is given once per hash. An edited recipe has a new hash and waits again.
   - A need no primitive can express is answered with the missing primitive named. A new primitive is a pull request to the dispatcher plus an install on the Box.
7. **Tools.** `box_ops_catalog`, `box_ops_compose`, `box_ops_run(recipe, idempotencyKey)`, `box_ops_enroll` (owner principal only).
8. **Who may call.** The grant names the player and a list of OAuth client hashes (`BOX_OPS_CLIENT_SHA256S`), so ChatGPT, claude.ai and later MCP clients use the same tools with no step per environment. `box_exec` and its single-client grant are unchanged.
9. **Receipts.** Each run stores a record: recipe hash, steps, each step's exit code and output, host key fingerprint, start and end time, requester hash. Readable from any granted client.

## Whose decision

- Wendell: running the bootstrap paste on the Box (this is the grant of host authority), each yes on a change recipe, each new primitive.
- The council: recipe wording, receipt shape, which read primitives the first catalog holds.

## The one step only Wendell can take

One paste on the Box as an admin, produced by `box_ops_enroll`: create `council-ops`, install the dispatcher and its allowlists, add the public key line, add the account to the `systemd-journal` group, add four sudoers lines (three `systemctl` verbs on the broker unit, one `find` as `bars-exec` over the broker journal folder). Rollback: delete the account, the dispatcher and the sudoers file.

## How we will know it failed

- `broker-status` cannot answer while the broker is stopped.
- A client outside the grant gets an answer, or any client gets a command run that is not a catalog primitive.
- A change recipe runs without a stored yes on its hash.
- A fresh ChatGPT or Claude conversation needs a file, a key or a relayed command from Wendell to run `broker-status`.
- The private half appears in a log, a record, a tool result or a chat.

## Qualification

Unit tests for the dispatcher (argument refusal, unknown primitive, oversize input), the composer (class of a recipe, hash stability) and the grant. Then live, in this order: enroll and paste; `broker-status` from ChatGPT and from Claude with receipts compared; `broker-status` with the broker stopped in a window Wendell names; a refused call from an ungranted client; a refused raw command over the same key; `broker-recover` after his yes; one recipe composed in chat from read primitives and run with no repo change. Only a live run counts as deployed or qualified.

## Not tested

- Council server egress to the Box on TCP 22. The deployment holds raw connections to its database on 5432.
- Whether the Box's `sshd_config` admits a new account without a change.
- Time for one SSH round trip inside a function call.
