---
name: finish
description: Take work from "the pull request is open" to done. Use before saying anything is finished, before marking a ticket done or closing it, when a pull request is still a draft, and when asked to audit drafts.
---

# Finish

Wendell, 2026-12-24: **"Done requires merged work if the work required a PR to be open."** A draft is work in
progress, whatever its description says.

## Before you call anything done

1. **Checks.** Run the repo's local check on the branch as it stands, merged with its default branch. Put the command
   and its result in the description.
2. **Conflicts.** Merge the default branch in and resolve them. Never rewrite history on a branch you did not start.
3. **Looks.** If it names a look he has not answered, it waits on him: say which look, in the description.
4. **Queue it.** Mark it ready. In bars-engine, label it `ship-next` and stop: the daily ship merges it. Elsewhere,
   follow that repo's merge rule.
5. **Hold the ticket.** Release it with hold and the reason `waiting on merge: <pull request>`. The server refuses
   `done` and `close` while the pull request is unmerged.
6. **After it merges**, close the ticket with the pull request link.

A draft that stays a draft says why, in one line at the top of its description: what is missing and who or what it
waits for. "Still a draft" with no reason is the failure this skill exists for (#1423: its ticket was closed as done
on 2026-12-14 and the work sat unshipped for ten days).

## Auditing drafts

Sort every open draft by what it needs next, from evidence and not from its description:

- **already in the default branch**: close it.
- **clean and green, nothing holds it**: finish it with the steps above.
- **conflicts**: merge and resolve, then check again.
- **red checks**: fix, or say which failure is on the default branch too.
- **no checks ran**: run them before believing it.
- **waiting on a look or a ruling**: leave it, and name the row.
- **replaced or abandoned**: close it, naming what replaced it.

## Seen when

Someone other than the doer can open the ticket and find a merged pull request behind it.
