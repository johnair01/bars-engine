---
name: unblock
description: Get Wendell past a step he is stuck on, above all admin, secrets and Vercel or GitHub settings. Use when he says "I'm blocked", "help me get unblocked", or a step on his Your steps tab keeps waiting. Runs the five basic moves and ends with the smallest step only he can take, or none.
---

# Unblock

Wendell, 2026-12-26: "I'd like to add the secret but I'm blocked on doing that kind of admin emotionally. I need to
have the agent help me get unblocked and create a remediation path", then "this needs to be a repeatable skill. And
we still need to look for work for you to do here."

The stuck step is a fault in the path until shown otherwise. Look for work you can do before asking him for any.

1. **Wake Up.** Name the step, what waits on it, and what breaks if it waits another week. Read the code or setting
   that needs it; do not repeat the old instruction from memory.
2. **Open Up.** Take what he says about the block as information about the step. Say in one sentence what makes it
   hard. Do not coach him to push through.
3. **Clean Up.** Try these in order and stop at the first that works:
   1. Remove the step (for a copied key: a short-lived sign-in, as in `src/lib/work/github-oidc.ts`).
   2. Do it yourself with a tool you hold (Vercel connector, `gh`, the board).
   3. Put it with his other steps of the same kind, for one sitting.
   4. Shrink it to one action on the device he has, with the exact link.
4. **Grow Up.** Name a capacity only if a tool can now take over a step he used to do. Look through Your steps and the
   failing jobs for others like it, and list each with its evidence.
5. **Show Up.** Do the agent's part now: the code, the tickets, the check. Then tell him what you took off him, what is left that is his (often nothing), and when you will look
   again. Schedule that check yourself.

**Secrets.** Never ask him to paste one into chat or a file. Never copy a key into a second place when the caller can
prove who it is. Before asking him to move a key, say what else that key opens.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`), or work a ticket with `work_begin`,
which records them.
