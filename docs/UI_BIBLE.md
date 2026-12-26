# The UI Bible in the code

Wendell, 2026-12-25: "Every game interface fails if it doesn't cite the UI bible in its components". And: "we need to
figure out a way to intelligently know we're doing this kind of work so we don't keep reinventing the wheel or having to
add it as a new refinement layer each time".

The Bible is a set of records in the Council store, starting at `global-user-ui-bible-v0-1`. Before this, no shipped page
cited it, and a ticket typed `ui-surface` pinned a note about contracts and not the Bible.

| Piece | What it does |
| --- | --- |
| `src/lib/ui/ui-bible.json` | The rules a component can cite, one per record, and the words that give interface work away |
| `public/ui/bible.css` | The rules as pieces to build with: panel, card, title, divider, buttons. Colours are in `/ui/tokens.css` |
| `scripts/ui-bible.mjs` | The check, the brief and the hook |

## How the work is recognised

1. **His words.** The `UserPromptSubmit` hook adds the rules to a session the first time a message is about an interface.
2. **The ticket.** `pushTicket` adds a note to the brief when the title or brief is about an interface, in every lane.
3. **The files.** After a write, the hook reads the changed files. A page, component or stylesheet that makes or styles a
   button, dialog or field is an interface, whatever anyone called it.
4. **The check.** `scripts/local/check.sh` fails the branch when a new interface file, or an older one that gained a
   control, cites no rule. Words can be missed; this step reads the code.

A citation is `@ui-bible <record id>` in a comment. The file also has to use a shared piece, so a pasted comment fails.

## What it does not do

It does not judge the look. A page can cite every rule and still be ugly, and that is what a look row is for. Older pages
that cite nothing are named when a branch touches them and do not fail until they gain a control. `admin` and `board`
folders are skipped, because they are Wendell's tools. Shapes drawn inside a 3D scene are not read.

The records behind the rules are his panel picks from Sheet 003, his notes on Living Grammar 010, and the draft Bible.
Most still say `candidate`. The Bible calls for serif titles; `UI_COVENANT.md` law 2 asks for a geometric face. The pieces
follow the Bible and `tokens.css`, which already uses Marcellus.
