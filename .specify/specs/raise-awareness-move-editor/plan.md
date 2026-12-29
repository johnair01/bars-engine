# Plan: Raising Awareness move editor

1. A pure module: parse the row, build the answer payload, enforce the length limit. Tests first.
2. The server page at the route above, owner check copied from the board owner gate.
3. A client component: five steps, original beside revision, browser-held work in progress.
4. A link from `/admin/raise-awareness`.
5. Confirm on a test row that the saved answer creates one ticket carrying the full text.
