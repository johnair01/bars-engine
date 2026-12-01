# `public/wa` — maps for the WorkAdventure world

Each folder here is one map (or one world) that WorkAdventure loads over HTTP. The maps are **generated**; the
`.tmj` and `tiles/` are build output, and the generator plus its design-language file are the source.

| Folder | Generator | Design language |
|---|---|---|
| `lantern-walk/` | `gen_lantern_walk.py` | the script itself (a single small map) |
| `calrunian-dojo/` | `gen_dojo.py` | `dojo-language.json` |
| `heaven-sect/` | `gen_sect.py` | `sect-base.json` + `levels/<map>.json` |

Run one with `python3 gen_<map>.py` (needs Pillow). Each generator checks itself before writing anything and exits
non-zero rather than emit a map it cannot vouch for.

## Publishing to the live box

The map-storage upload runs WorkAdventure's own `MapValidator`, so publishing a
world is the gate, not a copy:

```sh
export WA_MAP_STORAGE_TOKEN="$(ssh box 'grep -E "^MAP_STORAGE_AUTHENTICATION_TOKEN=" /opt/workadventure/.env | cut -d= -f2')"
npm run wa:publish -- public/wa/calrunian-dojo
npm run wa:publish -- public/wa/heaven-sect --dir heaven-sect
```

Publishing replaces the remote directory in full. `--dry-run` validates and
builds the archive without uploading. The operator guide is
[`docs/WA_IDENTITY_AND_ASSETS.md`](../../docs/WA_IDENTITY_AND_ASSETS.md).

## Woka sheets (player characters)

> **Deprecated figure (Wendell, 2026-11-29: use the accepted sprites).** The sheets in `woka/sheets/<nation>/`,
> `woka/sheets-tall/<nation>/`, `woka/catalog.json` and the parts in `woka/layers/{body,eyes,hair,clothes,hat,accessory}/`
> are palette variants of the Ninja Adventure monk. No player picks, saves or is drawn as them: the picker, the
> character-create step and `/api/room/access` offer the Heaven sect parts only, and a saved or guest look that names
> an old part opens as a sect disciple in the player's nation robe (`resolvePlayerLook`, `sectStarterIdsFor` in
> `src/lib/wa/woka.ts`). The files stay so an old id still reads; `npm run wa:woka` and `npm run wa:layers` rebuild
> them and are kept for that only. New player art goes in `woka/sect-parts/`.

`public/wa/woka/` is the WorkAdventure avatar catalog. A texture is a 96x128
sheet (3 frames x 4 facings, 32 px cells); the texture id carries the nation and
archetype (`wa:argyra:bold-heart`) so a WorkAdventure choice becomes
`Player.avatarConfig`. Regenerate the provisional Calrunian catalog with:

```sh
npm run wa:woka
python3 public/wa/check_assets.py --woka public/wa/woka/sheets/argyra/bold-heart.png
```

### Heaven sect looks and parts

`catalog-sect.json` lists the 26 Heaven sect characters (six Elders, Master Yun, eighteen disciples and one guest look) drawn
from the sect style kit. Each has a stock sheet in `woka/sheets/sect/` (96x128) and a tall one in
`woka/sheets-tall/sect/` (96x256, 32x64 cells) that the wa-tall fork reads with `?fh=64`. These whole looks are for
NPCs only: no player, guests included, can pick, save or be echoed one (Wendell, 2026-11-28: "players even guests
shouldn't be able to play elders", and the appearance "follows the woka steps"). Their ids start `wa:sect:`. Master Yun, the dojo master (`wa:sect:yun`, kind `npc-master`), is not an Elder: he is
composed from the sect parts by `calrunian-dojo/build_yun.py` (silver topknot, slate tunic with a gold sash, a jian), and
the dojo and the court draw him from `calrunian-dojo/src16/YunSect.png` (a native 32 px sheet, `native_sheets` in the language files).
`npm run wa:woka` rewrites `catalog.json` only, so it leaves this file alone.

Players build a sect appearance in the woka steps instead. `layers/catalog-sect.json` lists the sect parts in
`woka/sect-parts/`, all 96x256 for the tall cell:

- **body:** 12 body types, female and male in six skin tones. The face and eyes are drawn in the body, so there is
  no eyes step.
- **hair:** 5 styles in 5 colours.
- **clothes:** robe, gown, tunic and cloak in the five nation colours. Choosing one never changes the player's
  nation.
- **hat:** straw hat, headband, hairpin and crown, plus long hair and the braid in 5 colours. WorkAdventure stacks
  the steps body, eyes, hair, clothes, hat, accessory, so hair drawn in the hair step would hide its tail under the
  clothes. In the hat step the tail draws over them, as the style kit draws it. A player with long hair or the braid
  can't also wear a hat.
- **accessory:** 11 held items.

`loadWokaLayerCatalog()` appends these parts, and `loadWokaLayerCatalog(path, null)` reads the main parts alone. The
parts are split from the kit by `wa-sprites/tools/sect_layers.py` in the project files. The steps list the sect parts
only. The first step offers two starter looks, `STARTER_LOOKS` in `src/lib/wa/woka.ts`: a female and a male sect
disciple, each saved as its sect parts. The Argyran sorceress look and its parts were removed on 2026-11-28
(Wendell: "we can totally lose the sorceress Argyran"). A guest or a saved look that still names them opens as the
male starter or as the matching sect parts (`RETIRED_LAYER_IDS` in `layer-catalog.ts`).

```sh
python3 public/wa/check_assets.py --woka public/wa/woka/sheets/sect/*.png
python3 public/wa/check_assets.py --woka --fh 64 public/wa/woka/sheets-tall/sect/*.png
python3 public/wa/check_assets.py --woka --fh 64 public/wa/woka/sect-parts/*/*.png
```

## Two contracts, both enforced

A map has to satisfy the client (`wa_export.py`, below) **and** the art (`check_assets.py`, and
[`docs/WA_ASSET_CONTRACT.md`](../../docs/WA_ASSET_CONTRACT.md)): square 32 px tiles, embedded tilesets whose
image is beside the map, `columns` and `tilecount` that agree with that image, every gid the layers use coming
from a tileset in that map, walkers that are 96×128 (3 frames × 4 facings), and a `LICENSE*` file under the
world's folder. A generator runs both checks before it writes anything. Either can be run by hand:

```sh
python3 public/wa/check_assets.py public/wa/calrunian-dojo --lang dojo-language.json
python3 public/wa/check_assets.py --woka public/wa/calrunian-dojo/sprites/monk-woka.png
```

The dojo is the exception to "generated": its map is owned by the WorkAdventure map editor
(`dojo-language.json` says `owner: editor`), so `gen_dojo.py` refuses to overwrite it and seeds into a scratch
directory instead.

## The rules WorkAdventure reads that Tiled does not show

`wa_export.py` holds these, applies them in `apply()`, and re-checks them in `check()`. A generator calls both just
before it writes its `.tmj`, so no map can drift out of conformance:

```python
sys.path.insert(0, os.path.dirname(HERE))          # this folder
from wa_export import apply as wa_apply, check as wa_check
...
wa_apply(tmj)
errors = wa_check(tmj)
if errors:
    print('WORKADVENTURE RULES FAILED:'); [print(' -', e) for e in errors]; sys.exit(1)
```

1. **`floorLayer` must be an Object Layer.** WorkAdventure refuses the whole map when a layer with that name is a
   tile layer, however correct it looks: *"Your map must have a layer named \"floorLayer\" of type \"Object
   Layer\""* ([`MapValidator.ts`](https://github.com/workadventure/workadventure/blob/master/libs/map-editor/src/GameMap/MapValidator.ts)).
   Floor *tiles* belong on a layer with another name (`floor`); `floorLayer` itself is an empty object layer.
2. **Collision is a tile property, not a layer.** WorkAdventure reads a boolean `collides` property on the tileset's
   tiles. A layer named `collisions` collides with nothing *and is drawn like any other layer* — so it must be
   hidden in Tiled. A hidden layer still collides: *"A layer hidden in Tiled still collides: maps use one to draw
   invisible walls."* That is why these maps keep their mask layer hidden and put `collides` on the tiles it uses.
3. **A `start` tile layer is the spawn point.** WorkAdventure marks every tile in a layer named `start` as a spawn
   position, so the tile is read, not just drawn — and a *collided* tile there spawns the player inside a wall.
   `apply()` repoints the marker at the ground tile beneath it, which keeps the spawn invisible and walkable.

Two more things that cost an afternoon if you learn them the hard way: tilesets must be embedded in the map (an
external `.tsj` is rejected), and the map is fetched by the *browser*, so the HTTP host must send
`Access-Control-Allow-Origin` for `/wa/**`.

## Sizing

Tiles are 32×32 because WorkAdventure characters are 32×32; anything else loads with a warning and looks wrong
against the walkers. Walker sheets follow the same grid: 96×128, three frames across and four facings down
(down, left, right, up).

## Art

`calrunian-dojo/src16/` keeps the original CC0 sheets beside the built tiles, with the licence, so a recoloured or
redrawn tile can always be traced back. Nothing ships here that cannot be traced to a source and a licence.
