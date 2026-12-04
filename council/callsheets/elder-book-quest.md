<!-- Provenance: this is the 2026-11-28 draft of the callsheet, copied from the council store's record
     elder-book-quest (where it was filed on 2026-11-28). The store holds the canonical signed copy;
     pipeline_status reads stage signings from the store. This file exists so the spec's intake line
     resolves inside this checkout. -->

# Elder book quest: one Elder offers one book quest on the map

Strand `elder-book-quest`. Draft written 2026-11-28 by the Claude Duet thread "Check which book quests The Skilled Helper and ILP have", in the shape of the sect-battle intake. Filed to the store as this strand's callsheet on 2026-11-28 at Wendell's yes in the thread ("Yes", 22:11 UTC).

## The ask

Wendell, 2026-11-28, in the WorkAdventure thread, asked for a review of the first hour of play, including "NPC quests from admin/books via MCP so the map can assign them to NPCs" and "making BARs in game". The review's recommended first slice was a bridge from the map to bars-engine and one Elder offering one book quest, with the BAR captured.

His later words, 2026-11-28, in order:

- On the first hour: character creation's reading also sets nation and archetype and teaches the game world; for demos, The Skilled Helper and Integral Life Practice come before MTGOA; NPCs give only sect quests at first, community quests start on the community board, and stewards can upgrade a community quest to a sect quest.
- After the board showed that neither book has an approved quest: "Let's try with alter ego effect. This is one I'm excited to explore because creating their character is an application of the alter ego effect"
- "Yeah I think we should be able to translate for each of the nations (quests that are meant to be solved by the emotion and elemental energy from each nation) / Hosting lunch and learns and reading another book are grammatical they would just need a bit of translation. Sales is essentially the intersection of gather resources and raise awareness / There are allyship applications of sales"
- "Before we do this we should have it go through the intake on the council board"

Who it is for: the people he shows the sect demo to first, then players of the Heaven sect on his WorkAdventure world. His blocker of 2026-11-26 was working NPCs inside the sect and demos he can show people.

## Intake

- **extends:** (Sage, ontology_objects) sprout, by the position in calrunian-sect.md's intake (the sect is a school in Sprout's world), at the Heaven sect's Gate Court on his WorkAdventure world, where the Elders already stand as sect sprites (PR 1042, merged 2026-11-28). The Elder gains a quest to give, and the sect quest board gains the quest she gave; no place of its own opens.
- **body:** (Shaman, intrinsic_pleasure) the player's avatar walks the Gate Court and stops beside an Elder. The quest itself is done in the player's own body off screen: Embodiment Exercise asks them to walk and behave as their alter ego for a few minutes and notice what changes. Default.
- **medium:** (Architect, implementation_translation) 2D on his WorkAdventure fork at world.masteringallyship.com, ruling cd-dojo-look-1, where he wrote "since it's to be a 2d version of the Heaven Sect we need to have multiple Rooms ... not unlike the stype of WorkAdventure and Gather Town". The Elder is a clickable map entity whose action opens a bars-engine panel over the map; the panel reads the quest from admin/books through the board server's book_quests tool and saves the player's note as a BAR on bars-engine.
- **first 60 seconds:** (Diplomat, agency_and_consent) The player walks into the Gate Court and sees the Shaman Elder with a quest mark. They press Space beside her, and she offers Embodiment Exercise in a sect voice, with the book's own wording one tap away. The player accepts or walks away; nothing is assigned without the accept. Once accepted, the quest shows on their side of the sect quest board, and a "Write what changed" box waits for their return.
- **references:** (Diplomat, design_intent) the review doc "The first hour in the Heaven sect: what plays and the holes"; the plan doc "Heaven sect in WorkAdventure: sprites and interactions plan" (Elders as clickable entities); the sect quest board drafted 2026-11-26 in project files (sect-quests/board); the Alter Ego Effect quest list on bars-engine.
- **keep:** (Regent, provenance_effects) his rulings: Elders are never playable, even by guests; NPCs give only sect quests at first; book quests come from admin/books; only he or a steward approves a quest into the sect; the BAR captured while doing a quest earns the card; quests are meant to be translated for each nation's emotion and element.
- **from the record:** (Sage, evidence_and_unknowns) his thread rulings of 2026-11-28 quoted above; the first-hour review; the board's read of 2026-11-28 (Alter Ego Effect: 67 approved quests; The Skilled Helper: none; Integral Life Practice: 142 drafts, none approved); calrunian-sect.md; the Deck as Cultivation doc.
- **to the board:** (Regent, decision_or_open_authority) none. The three choices below are answered from the record as positions he can flip.
- **primitives:** style the sect pixel style kit (style-kit/atlas.json, 16 by 32 frames, outline #141b1b); mechanics progression-practice-based-growth, narrative-service-as-response; ontology Character, Encounter, Rule
- **footing:** his thread rulings of 2026-11-28; the first-hour review; the board's quest read of 2026-11-28.

## Positions the record answers

Each position stands unless he flips it. Undo is written beside each one.

- `ebq-quest`: The first Elder quest is Alter Ego Effect's "Embodiment Exercise", because it is already approved, it is a body practice that fits a world you walk through, and the note the player writes is a natural BAR. Character creation from the book's first four quests (Identify Your Field of Play, Create, Define and Name Your Alter Ego) follows as its own strand. Undo: he names another quest.
- `ebq-elder`: The Shaman Elder offers it, because the quest works through the body and the Shaman holds the body line. Undo: he names another Elder.
- `ebq-wording`: Until the rules for translating a quest into each nation land (being worked out with the card game rules), the Elder speaks the quest in a sect voice and the book's own wording stays one tap away. Undo: the demo waits for the translation rules.

## Holes the first slice has to close (from the first-hour review)

- No bridge from the map to bars-engine yet.
- The bars-engine session cookie is not set for framed pages, so a panel over the map is likely signed out (untested).
- Signing up through the map skips nation and archetype, and making a BAR is blocked without them.
- No NPC dialogue on the map, and no link from an NPC to a quest.
