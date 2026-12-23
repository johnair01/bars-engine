"""The asset half of the five map rules: does this map's art fit the world it belongs to?

usage: python3 check_assets.py <map dir> [--lang dojo-language.json]
       python3 check_assets.py --woka sprites/monk-woka.png [...]
       python3 check_assets.py --woka --fh 64 woka/sheets-tall/sect/*.png   (tall sheets for the wa-tall fork)
       (generators call check_map(), check_language(), check_woka() directly, before writing)

The rules are written out in docs/WA_ASSET_CONTRACT.md. What is checked here is the part a machine can
settle: grid, sheet geometry, embedded tilesets, tile ranges, woka frame layout, and that art carries a
licence. What is not checked here is style — a palette that reads as the dojo, a room that feels like a
room. Those are review, and saying so is part of the contract.

No Pillow: a PNG's size is two integers at a fixed offset, and this has to run in CI wherever Python is.
"""
import json
import os
import struct
import sys

PNG_SIG = b"\x89PNG\r\n\x1a\n"
# Tiled packs three flags into the high bits of a gid; the tile number is the rest.
GID_MASK = 0x0FFFFFFF
WOKA_W, WOKA_H, WOKA_FRAMES, WOKA_FACINGS = 96, 128, 3, 4
# The wa-tall play fork reads ?fh=64 and cuts 32x64 cells, so its sheets are twice as tall.
WOKA_FRAME_HEIGHTS = (32, 64)


def png_size(path):
    """(width, height) of a PNG, or raise ValueError if it is not one."""
    with open(path, "rb") as f:
        head = f.read(33)
    if len(head) < 24 or head[:8] != PNG_SIG:
        raise ValueError("not a PNG")
    if head[12:16] != b"IHDR":
        raise ValueError("first chunk is not IHDR")
    return struct.unpack(">II", head[16:24])


def find_licence(root):
    """The first licence file under root, or None. Art without a licence cannot ship."""
    for dirpath, dirnames, filenames in os.walk(root):
        if os.path.relpath(dirpath, root).count(os.sep) > 1:
            dirnames[:] = []
            continue
        for name in sorted(filenames):
            if name.upper().startswith("LICENSE") or name.upper().startswith("COPYING"):
                return os.path.join(dirpath, name)
    return None


def check_language(lang, root):
    """The sheets a design language names: on disk, PNG, usable, and under a licence.

    Strings beginning "note:" are not failures. A pack's source sheet often has a bleed of a few pixels past
    its last whole cell (TilesetFloor.png is 352x417): the generator crops to whole cells, so the source is
    usable and the note is there to be printed, not to stop a build. The strict grid rule is enforced on the
    drawn-up sheets the map actually loads, in check_map()."""
    errs = []
    src_px = lang.get("src_px", 32)
    if not lang.get("sheets"):
        errs.append("the language names no sheets: there is nothing to draw a map out of")
    for name, rel in (lang.get("sheets") or {}).items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            errs.append(f'sheet "{name}" points at {rel}, which is not there')
            continue
        try:
            w, h = png_size(path)
        except ValueError as error:
            errs.append(f'sheet "{name}" ({rel}) cannot be read as a PNG: {error}')
            continue
        if w < src_px or h < src_px:
            errs.append(f'sheet "{name}" ({rel}) is {w}x{h}: smaller than one {src_px} px cell')
        elif w % src_px or h % src_px:
            errs.append(f'note: sheet "{name}" ({rel}) is {w}x{h}, so its last column/row is a partial cell; '
                        f'the generator crops to {w // src_px}x{h // src_px}')
    if not find_licence(root):
        errs.append(f"no LICENSE* file under {root}: every sheet has to say where it came from and under what licence")
    return errs


def check_map(tmj, map_dir):
    """The art a map actually references: embedded tilesets on the map's own grid, gids inside them."""
    errs = []
    tw, th = tmj.get("tilewidth"), tmj.get("tileheight")
    if tw != th:
        errs.append(f"map tiles are {tw}x{th}: only square tiles line up with a whole-tile grid")
    for ts in tmj.get("tilesets") or []:
        label = ts.get("name") or ts.get("firstgid")
        if ts.get("source"):
            errs.append(f'tileset "{label}" is external ({ts["source"]}): WorkAdventure loads embedded tilesets only')
            continue
        image = ts.get("image")
        if not image:
            errs.append(f'tileset "{label}" has no image: a tileset with no art is a hole in the map')
            continue
        path = os.path.join(map_dir, image)
        if not os.path.isfile(path):
            errs.append(f'tileset "{label}" is drawn from {image}, which is not beside the map')
            continue
        try:
            w, h = png_size(path)
        except ValueError as error:
            errs.append(f'tileset "{label}" image {image} cannot be read as a PNG: {error}')
            continue
        colw, colh = ts.get("tilewidth"), ts.get("tileheight")
        if colw != tw or colh != th:
            errs.append(f'tileset "{label}" tiles are {colw}x{colh}, the map is {tw}x{th}: the art would not line up')
        if not colw or not colh:
            continue
        if w % colw or h % colh:
            errs.append(f'tileset "{label}" image {image} is {w}x{h}, not a whole number of {colw}x{colh} tiles')
            continue
        columns = ts.get("columns")
        if columns != w // colw:
            errs.append(f'tileset "{label}" says {columns} columns, its image is {w // colw} tiles wide')
        count = ts.get("tilecount")
        if count is not None and count > (w // colw) * (h // colh):
            errs.append(f'tileset "{label}" claims {count} tiles, its image holds {(w // colw) * (h // colh)}')
    ranges = [(ts.get("firstgid") or 1, ts.get("tilecount")) for ts in tmj.get("tilesets") or [] if ts.get("tilecount")]
    for layer in tmj.get("layers") or []:
        data = layer.get("data")
        if not data:
            continue
        for gid in set(data):
            gid &= GID_MASK
            if gid == 0:
                continue
            if not any(lo <= gid < lo + n for lo, n in ranges):
                errs.append(f'layer "{layer.get("name")}" uses tile {gid}, which no tileset in this map provides')
                break
    return errs


def check_woka(paths, frame_height=32):
    """Walkers are a fixed layout: 3 frames across, 4 facings down, left, right, up.

    frame_height 32 is stock WorkAdventure (96x128). 64 is the wa-tall fork's ?fh=64 cell (96x256).
    """
    errs = []
    if frame_height not in WOKA_FRAME_HEIGHTS:
        return [f"frame height {frame_height} is not one WorkAdventure reads: use one of {WOKA_FRAME_HEIGHTS}"]
    want_h = WOKA_FACINGS * frame_height
    for path in paths:
        if not os.path.isfile(path):
            errs.append(f"{path} is missing: the map names a walker that does not exist")
            continue
        try:
            w, h = png_size(path)
        except ValueError as error:
            errs.append(f"{path} cannot be read as a PNG: {error}")
            continue
        if (w, h) != (WOKA_W, want_h):
            errs.append(f"{os.path.basename(path)} is {w}x{h}: WorkAdventure walkers at frame height {frame_height} "
                        f"are {WOKA_W}x{want_h} ({WOKA_FRAMES} frames x {WOKA_FACINGS} facings, 32x{frame_height} px each)")
    return errs


def fatal(errs):
    """Errors that must stop a build: everything except the notes check_language() prints."""
    return [e for e in errs if not e.startswith("note:")]


def check_elder_quest(map_dir, tmj, tmj_path):
    """A map with `script: elder-quest.js` owes its pieces (spec elder-book-quest, FR-021): the lines file exists
    beside it, the elder is one of the map's rooms, the lines are whole, and the lines' questTitle matches the link
    record the level carries. Each miss names the file, so a map that would speak of a quest with nothing behind it
    never publishes. The link record itself lives in src/lib/wa/elder-quest.ts; the level's quest block repeats the
    quest title so this check can hold without importing TypeScript."""
    errs = []
    props = {p["name"]: p.get("value") for p in tmj.get("properties", [])}
    # Since 2026-12-11 the court's own script carries the Elder's offer (WorkAdventure runs one map script), so a map
    # owes these pieces when it draws a quest mark for an Elder, whatever its script is called.
    marks = any(str(l.get("name", "")).startswith("quest-elder-") for l in tmj.get("layers", []))
    if props.get("script") != "elder-quest.js" and not marks:
        return errs
    lines_path = os.path.join(map_dir, "elder-lines.json")
    if not os.path.exists(lines_path):
        return [f"{lines_path}: the map's elder-quest script has no lines file"]
    try:
        with open(lines_path) as f:
            lines = json.load(f)
    except (OSError, ValueError) as e:
        return [f"{lines_path}: unreadable ({e})"]
    rooms = set()
    for l in tmj.get("layers", []):
        if l.get("name") != "areas":
            continue
        for o in l.get("objects", []):
            for p in o.get("properties", []):
                if p.get("name") == "role":
                    rooms.add(p.get("value"))
    elder = lines.get("elder")
    if elder not in rooms:
        errs.append(f"{lines_path}: elder {elder!r} is not one of the map's rooms")
    first = lines.get("first")
    if not isinstance(first, list) or not first:
        errs.append(f"{lines_path}: no first-visit lines")
    else:
        for line in first:
            if not isinstance(line, str) or not line.strip():
                errs.append(f"{lines_path}: a first-visit line is empty")
    ret = lines.get("return")
    if not isinstance(ret, list) or not ret:
        errs.append(f"{lines_path}: no return lines")
    if not lines.get("writtenAheadLine"):
        errs.append(f"{lines_path}: no writtenAheadLine (FR-010: the voice carries it)")
    stem = os.path.splitext(os.path.basename(tmj_path))[0]
    level_path = os.path.join(map_dir, "levels", stem + ".json")
    if not os.path.exists(level_path):
        errs.append(f"{level_path}: no level file to read the link record from")
    else:
        try:
            with open(level_path) as f:
                q = (json.load(f) or {}).get("quest") or {}
            if not q.get("questTitle"):
                errs.append(f"{level_path}: the quest block names no questTitle")
            elif lines.get("questTitle") and lines["questTitle"] != q["questTitle"]:
                errs.append(f"{lines_path}: questTitle {lines['questTitle']!r} does not match the link record {q['questTitle']!r}")
        except (OSError, ValueError) as e:
            errs.append(f"{level_path}: unreadable ({e})")
    return errs


def run_all(map_dir, lang=None):
    """Everything above, for one map directory."""
    errs = []
    if lang:
        errs += check_language(lang, map_dir)
    tmj_path = None
    for name in sorted(os.listdir(map_dir)) if os.path.isdir(map_dir) else []:
        if name.startswith("._") or name.startswith("."):
            continue  # AppleDouble and other shadow files are not maps
        if name.endswith(".tmj"):
            tmj_path = os.path.join(map_dir, name)
            break
    if tmj_path:
        with open(tmj_path) as f:
            tmj = json.load(f)
            errs += check_map(tmj, map_dir)
            errs += check_elder_quest(map_dir, tmj, tmj_path)
    else:
        errs.append(f"no .tmj in {map_dir}: nothing to check the art against")
    wokas = []
    sprites = os.path.join(map_dir, "sprites")
    if os.path.isdir(sprites):
        wokas = [os.path.join(sprites, n) for n in sorted(os.listdir(sprites)) if n.endswith(".png")]
    if wokas:
        errs += check_woka(wokas)
    return errs


def main(argv):
    if not argv:
        print(__doc__.strip())
        return 2
    errs = []
    if argv[0] == "--woka":
        rest = argv[1:]
        frame_height = 32
        if "--fh" in rest:
            i = rest.index("--fh")
            try:
                frame_height = int(rest[i + 1])
            except (IndexError, ValueError):
                print("--fh needs a number: 32 or 64")
                return 2
            rest = rest[:i] + rest[i + 2:]
        errs = check_woka([a for a in rest if not a.startswith("--")], frame_height)
    else:
        map_dir = os.path.abspath(argv[0])
        lang = None
        if "--lang" in argv:
            with open(os.path.join(map_dir, argv[argv.index("--lang") + 1])) as f:
                lang = json.load(f)
        errs = run_all(map_dir, lang)
    notes = [e for e in errs if e.startswith("note:")]
    errs = [e for e in errs if not e.startswith("note:")]
    for note in notes:
        print(" ", note)
    if errs:
        print("ASSET CONTRACT FAILED:")
        for e in errs:
            print(" -", e)
        return 1
    print("asset contract: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
