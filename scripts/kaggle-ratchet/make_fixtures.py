"""Writes fixtures/*.json: the shared cases the notebook check and, later, the board copy must agree on.

Run: python3 scripts/kaggle-ratchet/make_fixtures.py. The ledger is the real grove strand (sets 002 and 003 and his
readings of Dec 19); shas for the Mountain Passage crops are synthetic (sha256 of the BAR id) until the crops are
on the stills path, and the fixtures say so.
"""
import copy, hashlib, json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from ratchet_turn import Recipe, recipe_sha

OUT = pathlib.Path(__file__).parent / 'fixtures'
fake = lambda s: hashlib.sha256(s.encode()).hexdigest()
C003 = {'bar': 'ui-aesthetic-sheet003-illustration-c', 'role': 'style', 'weight': 0.8,
        'sha': 'a5a41e96a2d27e400d1c9e8406624763e0e498d5150038c064d05cb03bf21b0f',
        'urls': ['https://bars-engine.vercel.app/board/stills/sha/a5a41e96a2d27e400d1c9e8406624763e0e498d5150038c064d05cb03bf21b0f.png'],
        'crop': [0.69, 0.125, 0.955, 0.375]}
ROOF = {'bar': 'mp-aesthetic-roof-profile', 'role': 'structure', 'weight': 0.6, 'sha': fake('mp-aesthetic-roof-profile'),
        'urls': ['https://bars-engine.vercel.app/board/stills/synthetic/mp-aesthetic-roof-profile.png']}
BLOSSOM = {'bar': 'mp-aesthetic-blossom', 'role': 'style', 'weight': 0.5, 'sha': fake('mp-aesthetic-blossom'),
           'urls': ['https://bars-engine.vercel.app/board/stills/synthetic/mp-aesthetic-blossom.png']}
FLOOR = {'prompt': 'painterly concept art of three blossom trees in a quiet stone courtyard, soft visible brushwork, broad deliberate color regions, simple silhouettes, matte limestone paving, warm late light pooling under the canopy against cool shade',
         'prompt_2': 'Calrunian sanctuary courtyard, restraint, human scale, generous negative space, a low stone bench beneath the blossoms, low stone walls, painted illustration',
         'negative': 'cartoon, cel shading, thick outlines, line art, anime, vector art, oversaturated, pagoda, pavilion, tiled roof, waterfall, boulders, rock clutter, photo, 3d render, game screenshot, text, letters, people, figure, interface, busy detail',
         'cfg': 5.0, 'steps': 30, 'size': [1216, 688], 'refs': [C003]}
SET3 = dict(FLOOR, prompt='painterly concept art of exactly three flowering plum trees with pale pink and white spring blossoms in a quiet limestone courtyard')
seeds = lambda base: list(range(base, base + 16))
G002 = {'turn': 'grove-002', 'strand': 'asset-ratchet', 'intent': 'three blossom trees in a Calrunian stone courtyard', 'stage': 'read',
        'recipe': FLOOR, 'variants': [{'name': 'c003-0.8', 'changes': {'cfg': 5.0}, 'seeds': list(range(7300, 7308))}],
        'sheet': {'sha': fake('sheet-002'), 'reference_shas': [C003['sha']], 'floor_best_shas': [fake('set-001-best')], 'variant_best_shas': {'c003-0.8': [fake('set-002-best')]}},
        'reading': {'source': 'author', 'fidelity_pct': 35, 'feelings': ['Triumph +2', 'Excitement +2'], 'words': '35% and triumph +2 and excitement +2', 'message_id': 'cmsg_01N4ZXK7kxyG4fCnhsje3TyM2HsQtaoGKevz2hMs9eoRFm'}}
G003 = {'turn': 'grove-003', 'strand': 'asset-ratchet', 'intent': 'three blossom trees in a Calrunian stone courtyard', 'stage': 'read',
        'parent': {'turn': 'grove-002', 'recipe_sha': recipe_sha(FLOOR)}, 'recipe': FLOOR,
        'variants': [{'name': 'set-003', 'changes': {'prompt': SET3['prompt']}, 'seeds': list(range(7400, 7408)), 'wording_from': ['research-2026-11-30-env-foundry-exp001-bible-v0_10-start-here']}],
        'sheet': {'sha': fake('sheet-003'), 'reference_shas': [C003['sha']], 'floor_best_shas': [fake('set-002-best')], 'variant_best_shas': {'set-003': [fake('set-003-best')]}},
        'reading': {'source': 'author', 'words': 'Yeah it went in the wrong direction', 'message_id': 'cmsg_01N4ZXK7kxyG4fCnhsje3TyMKHHtgudpXGrt8JB2qRuasd'}}
LEDGER = [G002, G003]
TURN4 = {'turn': 'grove-004', 'strand': 'asset-ratchet', 'intent': 'three blossom trees in a Calrunian stone courtyard', 'stage': 'planned',
         'parent': {'turn': 'grove-002', 'recipe_sha': recipe_sha(FLOOR)}, 'recipe': FLOOR,
         'variants': [
             {'name': 'R', 'changes': {'refs': [C003, ROOF]}, 'seeds': seeds(7500)},
             {'name': 'B', 'changes': {'refs': [C003, BLOSSOM]}, 'seeds': seeds(7600)},
             {'name': 'W', 'changes': {'prompt_2': 'Calrunian sanctuary courtyard, concave eaves with lifted corners and an articulated ridge, overlapping blue-grey ceramic roof tiles, pink flowering canopy with restrained petal scatter, low stone bench, painted illustration'},
              'seeds': seeds(7700), 'wording_from': ['mp-aesthetic-roof-profile', 'mp-aesthetic-roof-tile', 'mp-aesthetic-blossom']}]}
SHEET4 = {'sha': fake('sheet-004'), 'reference_shas': [C003['sha'], ROOF['sha'], BLOSSOM['sha']], 'floor_best_shas': [fake('set-002-best')],
          'variant_best_shas': {n: [fake(f'004-{n}-{i}') for i in range(4)] for n in 'RBW'}}

def t4(**edits):
    t = copy.deepcopy(TURN4); t.update(edits); return t

cases = {
 '01-turn4-plan-accept': (LEDGER, TURN4, 'accept', 'Turn 4 as planned: three variants, one change each, 16 seeds each, words cite their BARs.'),
 '02-parent-not-floor': (LEDGER, t4(parent={'turn': 'grove-003', 'recipe_sha': recipe_sha(FLOOR)}), 'refuse', 'Turn 3 never moved the floor; the parent must be grove-002.'),
 '03-wrong-recipe-sha': (LEDGER, t4(parent={'turn': 'grove-002', 'recipe_sha': recipe_sha(SET3)}), 'refuse', 'The parent sha must be the floor recipe.'),
 '04-recipe-not-floor': (LEDGER, t4(recipe=SET3), 'refuse', 'Changes go in variants; the base recipe is the floor (turn 3 started from new words).'),
 '05-two-changes': (LEDGER, t4(variants=[{'name': 'RW', 'changes': {'refs': [C003, ROOF], 'prompt': 'x'}, 'seeds': seeds(7500), 'wording_from': ['mp-aesthetic-roof-profile']}]), 'refuse', 'Turn 3 changed five things at once.'),
 '06-weight-only': (LEDGER, t4(variants=[{'name': 'w95', 'changes': {'refs': [dict(C003, weight=0.95)]}, 'seeds': seeds(7500)}]), 'refuse', 'Turn 3: weights barely changed the images.'),
 '07-words-without-bar': (LEDGER, t4(variants=[{'name': 'eaves', 'changes': {'prompt_2': 'low stone walls under simple planar slate eaves'}, 'seeds': seeds(7500)}]), 'refuse', 'Turn 3 described roofs in words; words must come from a BAR.'),
 '08-few-seeds': (LEDGER, t4(variants=[dict(TURN4['variants'][0], seeds=[7500, 7500, 7501])]), 'refuse', 'Distinct seeds, at least 8.'),
 '09-shown-without-sheet': (LEDGER, t4(stage='shown'), 'refuse', 'Every shown turn carries the side-by-side.'),
 '10-shown-with-sheet': (LEDGER, t4(stage='shown', sheet=SHEET4), 'accept', 'Shown with reference, floor best and each variant best.'),
 '11-scorer-moves-floor': (LEDGER, t4(stage='read', sheet=SHEET4, reading={'source': 'scorer', 'fidelity_pct': 99}, floor_to='W'), 'refuse', 'Turn 3 scored 0.99 and he judged it wrong.'),
 '12-author-moves-floor': (LEDGER, t4(stage='read', sheet=SHEET4, reading={'source': 'author', 'fidelity_pct': 45, 'feelings': ['Triumph +1'], 'words': 'fixture reading'}, floor_to='W'), 'accept', 'His reading moves the floor to W.'),
 '13-drops-floor-reference': (LEDGER, t4(variants=[{'name': 'roof-only', 'changes': {'refs': [ROOF]}, 'seeds': seeds(7500)}]), 'refuse', 'A variant keeps the references the floor passed with.'),
 '14-first-turn-empty-ledger': ([], {k: v for k, v in TURN4.items() if k != 'parent'}, 'accept', 'A first turn starts its own floor.'),
}
OUT.mkdir(exist_ok=True)
for name, (ledger, turn, expect, why) in cases.items():
    (OUT / f'{name}.json').write_text(json.dumps({'why': why, 'expect': expect, 'ledger': ledger, 'turn': turn}, indent=1) + '\n')
print(len(cases), 'fixtures')
