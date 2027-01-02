---
name: librarian-capacity-intake
description: The Skill Librarian's intake for a capacity the skill tree lacks. Use when a Grow Up or a ticket names a capacity missing from capacity-tree-001, when a chat asks the Librarian for a new capacity, or when Wendell says to send a capacity to the Librarian. Runs the five basic moves and fills a CapacityIntakeRun.
---

# Capacity intake

The Skill Librarian takes in one request for a capacity and ends it in one verdict. She keeps junk off the tree:
copies, single tools, ranks and excuses for a build. The type is `CapacityIntakeRun` in
`backend/app/contracts/practice_moves.py`; a run is finished when it validates. Its `SOURCES` are council store
records; before running, search the store for a record that supersedes one and follow the newer text. Wendell,
2027-01-02: "we need a skill for the librarian to validate the need of a new capacity and work through her own intake
and production process to make sure junk isn't gumming up the system".

**Who runs it.** Only the Skill Librarian (`work_begin` with worker `Skill Librarian`). The asker leaves the judging
to her.

1. **Wake Up.** Take the request whole: its ticket or BAR, the capacity in the asker's words, who asked, and every
   case. A case is one time the capacity was missing or used, with a ref that shows it, its doer, and who checked it.
   Read `live/capacity-tree-001/tree.json` and record its sha, and read the library records (the skill library
   contract, the practice library, the kits the request points to).
2. **Open Up.** Search the tree's lines, its unplaced list, its not-yet-placed groups and the library. Record the
   words searched. For each node that comes close, say where it sits and whether it is the same ability, near it, or
   unrelated, and why. One request copies one node at most.
3. **Clean Up.** Run the five tests, each once, with its evidence:
   - `has-a-case`: the request carries at least one case.
   - `checked-by-another`: someone other than a case's doer checked it. Read the ref yourself.
   - `not-a-build-excuse`: the request stands without a build waiting to be logged as growth
     (grow-up-needs-skill-tree-ruling-001).
   - `carries-no-rank`: it names no level, score or rank (capacity-tree-clean-up-001 rule 1).
   - `not-a-tool-or-procedure`: it is more than one tool or one procedure (tool-shed-lines-grain-ruling-001).
4. **Grow Up.** Skipped, unless the intake itself left a critical mass of compost
   (grow-up-needs-critical-mass-of-compost-ruling-001). A Grow Up that runs names a capacity on the tree.
5. **Show Up.** Name the verdict the moves add up to. The contract works it out in this order and refuses any other:

   | Found | Verdict | Where it goes |
   |---|---|---|
   | no case | `return` | back to the asker, asking for a case |
   | a build's excuse or a rank | `decline` | the asker, with the reason |
   | the same ability is already a node | `fold` | `into` that node; the case becomes its evidence |
   | one tool or one procedure | `library` | `into` one of the fifteen lines, as a practice |
   | no one but the doer checked it | `return` | back to the asker, asking for a witness |
   | three or more cases | `term-pass` | the term pass (six-faces skill); he decides |
   | otherwise | `admit` | the tree's unplaced list, under its own name |

   Then make the change on the tree or in the library, under the request's own ticket, in its own Show Up. The reason
   is written for the asker in plain words.

Log each move with `create_custom_bar` and `log_move` (`docs/move-protocol.md`), and close each with its charge card.
A verdict that surprised the asker is a weed for the Librarian, filed with the run.
