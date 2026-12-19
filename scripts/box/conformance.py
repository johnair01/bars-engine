"""Conformance checks that read real files, run on the box, and sign what they found (ticket cmxt9p1tr08lmkv9nr26ha3cz).

Standard library only, no model, no network. It reads an effective design contract as JSON (the shape of
backend/app/contracts/schema/effective-contract.schema.json: {contract_id, version, rules:[{kind, key, ...}]}) and one
specimen: a GLB, optionally a texture PNG for the palette and a reference mask PNG for the silhouette.

A rule it cannot measure from the files given is reported "unmeasured" and the receipt is not ok: a missing measurement is
never a pass. The receipt is HMAC-signed with the box key in the style of trusted_producer.attest, and
src/lib/board/conformance.ts verifies it inside asset_verify.

  python3 scripts/box/conformance.py --contract c.json --glb m.glb [--texture t.png] [--mask ref.png] --out conformance.json
  (the key comes from BOX_RECEIPT_KEY, at least 32 bytes; --key-file is for tests)
"""
import argparse, hashlib, hmac, json, math, os, struct, sys, time, zlib

PASS, FAIL, UNMEASURED = "pass", "fail", "unmeasured"
PALETTE_COVERAGE_FLOOR = 0.9   # share of sampled pixels that must sit within delta_e_max of some swatch
SAMPLE_MAX = 4096


def _plain(o):
    """Integral floats become ints so the TypeScript verifier, which cannot tell 2.0 from 2, signs the same bytes."""
    if isinstance(o, float) and o == int(o): return int(o)
    if isinstance(o, dict): return {k: _plain(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [_plain(v) for v in o]
    return o


def canon(o):
    return json.dumps(_plain(o), sort_keys=True, separators=(",", ":")).encode()


def sha256(b):
    return hashlib.sha256(b).hexdigest()


# ---- GLB ---------------------------------------------------------------------------------------------------------
def read_glb(raw):
    return read_glb_chunks(raw)[0]


def read_glb_chunks(raw):
    """The JSON document and the BIN chunk (b"" when there is none)."""
    if len(raw) < 20 or raw[:4] != b"glTF":
        raise ValueError("not a GLB")
    off, doc, bin_ = 12, None, b""
    while off + 8 <= len(raw):
        n, kind = struct.unpack_from("<I4s", raw, off)
        if kind == b"JSON":
            doc = json.loads(raw[off + 8: off + 8 + n].decode("utf8"))
        elif kind == b"BIN\x00":
            bin_ = raw[off + 8: off + 8 + n]
        off += 8 + n
    if doc is None:
        raise ValueError("GLB has no JSON chunk")
    return doc, bin_


# KHR_mesh_quantization: a normalized integer accessor reads as v / max for its type (signed ones clamp at -1).
_NORM = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}


def _dequant(a, v):
    d = _NORM.get(a.get("componentType")) if a.get("normalized") else None
    return [max(x / d, -1.0) for x in v] if d else list(v)


def _mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def _local(n):
    if "matrix" in n:
        m = n["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]  # column-major in glTF
    x, y, z, w = n.get("rotation", [0, 0, 0, 1])
    sx, sy, sz = n.get("scale", [1, 1, 1])
    tx, ty, tz = n.get("translation", [0, 0, 0])
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[r[0][0] * sx, r[0][1] * sy, r[0][2] * sz, tx], [r[1][0] * sx, r[1][1] * sy, r[1][2] * sz, ty],
            [r[2][0] * sx, r[2][1] * sy, r[2][2] * sz, tz], [0, 0, 0, 1]]


def _worlds(doc):
    nodes, out = doc.get("nodes", []), {}
    roots = [i for sc in doc.get("scenes", []) for i in sc.get("nodes", [])] or [
        i for i in range(len(nodes)) if not any(i in n.get("children", []) for n in nodes)]
    stack = [(i, [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]) for i in roots]
    while stack:
        i, parent = stack.pop()
        if i in out:
            continue
        out[i] = _mul(parent, _local(nodes[i]))
        stack += [(c, out[i]) for c in nodes[i].get("children", [])]
    return out


# EXT_meshopt_compression, ATTRIBUTES mode (codec v0): a small decoder so the first inverse bind matrix of a compressed
# skinned body can be read without gltfpack. Cheaper than shelling out: nothing to install on the box, and the same
# standard-library-only script keeps working. Only the no-filter case is handled; anything else raises ValueError.
def meshopt_attributes(buf, count, stride):
    if not buf or buf[0] != 0xA0 or len(buf) < 1 + stride:
        raise ValueError("not a meshopt v0 attribute buffer")
    block = min((8192 // stride) & ~15, 256)
    tail = buf[len(buf) - stride:]
    pos, out, last = 1, bytearray(count * stride), bytearray(tail)
    for start in range(0, count, block):
        n = min(block, count - start)
        groups = (n + 15) // 16
        hdr = (groups + 3) // 4
        for k in range(stride):
            h, pos = buf[pos: pos + hdr], pos + hdr
            prev, col = last[k], []
            for g in range(groups):
                mode = (h[g // 4] >> ((g % 4) * 2)) & 3
                bits = (0, 2, 4, 8)[mode]
                vals = [0] * 16
                if bits:
                    size = 16 * bits // 8
                    pk, pos = buf[pos: pos + size], pos + size
                    per = 8 // bits
                    esc = (1 << bits) - 1
                    for i in range(16):
                        v = (pk[i // per] >> (8 - bits - (i % per) * bits)) & esc
                        if bits < 8 and v == esc:
                            v, pos = buf[pos], pos + 1
                        vals[i] = v
                for i in range(16):
                    v = vals[i]
                    prev = (prev + ((v >> 1) ^ -(v & 1))) & 255
                    col.append(prev)
            for i in range(n):
                out[(start + i) * stride + k] = col[i]
            last[k] = col[n - 1]
        last = bytearray(out[(start + n - 1) * stride: (start + n) * stride])
    return bytes(out)


def _ibm(doc, bin_, skin, bufs=None):
    """The first inverse bind matrix as a 4x4 (row-major), or None when it is absent or in a compressed buffer view."""
    if "inverseBindMatrices" not in skin or not bin_:
        return None
    a = doc["accessors"][skin["inverseBindMatrices"]]
    bv = doc.get("bufferViews", [])[a.get("bufferView", -1)] if "bufferView" in a else None
    if bv is None or a.get("componentType") != 5126:
        return None
    mo = (bv.get("extensions") or {}).get("EXT_meshopt_compression")
    if mo:
        if mo.get("mode", "ATTRIBUTES") != "ATTRIBUTES" or mo.get("filter", "NONE") != "NONE" or mo.get("buffer", 0) != 0:
            return None
        o = mo.get("byteOffset", 0)
        try:
            dec = meshopt_attributes(bin_[o: o + mo["byteLength"]], mo["count"], mo["byteStride"])
        except (ValueError, IndexError):
            return None
        m = struct.unpack_from("<16f", dec, a.get("byteOffset", 0))
        if abs(m[3]) + abs(m[7]) + abs(m[11]) > 1e-3 or abs(m[15] - 1) > 1e-3:
            return None  # not a matrix: the decode is wrong, so do not guess
    elif bv.get("extensions"):
        return None
    else:
        m = struct.unpack_from("<16f", bin_, bv.get("byteOffset", 0) + a.get("byteOffset", 0))
    return [[m[c * 4 + r] for c in range(4)] for r in range(4)]


def _apply(m, p):
    return [sum(m[r][k] * p[k] for k in range(3)) + m[r][3] for r in range(3)]


def _size(doc, bin_):
    """World-space size in the file's units (metres by glTF convention), or (None, why) when it cannot be read honestly.

    A mesh's POSITION min/max are dequantized and carried through its node's world matrix. A skinned mesh is placed by
    its skin instead (glTF ignores the mesh node's transform): in the bind pose a vertex lands at world(joint) x
    inverseBind(joint) x v, read from the first joint. Its inverse bind matrices often sit in a meshopt-compressed
    buffer, which this standard-library script cannot decode; that size is reported as unmeasured, never as raw integers.
    """
    acc, nodes, worlds = doc.get("accessors", []), doc.get("nodes", []), _worlds(doc)
    lo, hi = None, None
    for i, n in enumerate(nodes):
        if "mesh" not in n or i not in worlds:
            continue
        m = worlds[i]
        if "skin" in n:
            skin = doc["skins"][n["skin"]]
            ibm = _ibm(doc, bin_, skin)
            j = skin.get("joints", [None])[0]
            if ibm is None or j not in worlds:
                return None, "skinned mesh with compressed or missing inverse bind matrices; size not read"
            m = _mul(worlds[j], ibm)
        for p in doc["meshes"][n["mesh"]].get("primitives", []):
            a = acc[p["attributes"]["POSITION"]]
            if "min" not in a or "max" not in a:
                continue
            a0, a1 = _dequant(a, a["min"]), _dequant(a, a["max"])
            for c in [[x, y, z] for x in (a0[0], a1[0]) for y in (a0[1], a1[1]) for z in (a0[2], a1[2])]:
                w = _apply(m, c)
                lo = w if lo is None else [min(u, v) for u, v in zip(lo, w)]
                hi = w if hi is None else [max(u, v) for u, v in zip(hi, w)]
    if lo is None and not any("mesh" in n for n in nodes):
        # A mesh that no node places is read in its own units (identity transform).
        for mesh in doc.get("meshes", []):
            for p in mesh.get("primitives", []):
                a = acc[p["attributes"]["POSITION"]]
                if "min" in a and "max" in a:
                    a0, a1 = _dequant(a, a["min"]), _dequant(a, a["max"])
                    lo = a0 if lo is None else [min(u, v) for u, v in zip(lo, a0)]
                    hi = a1 if hi is None else [max(u, v) for u, v in zip(hi, a1)]
    if lo is None:
        return None, "no mesh with POSITION bounds"
    return {"width": hi[0] - lo[0], "height": hi[1] - lo[1], "depth": hi[2] - lo[2]}, None


def glb_facts(doc, bin_=b""):
    acc = doc.get("accessors", [])
    tris = 0
    for m in doc.get("meshes", []):
        for p in m.get("primitives", []):
            mode = p.get("mode", 4)
            if "indices" in p:
                n = acc[p["indices"]]["count"]
            else:
                n = acc[p["attributes"]["POSITION"]]["count"]
            tris += n // 3 if mode == 4 else (max(n - 2, 0) if mode in (5, 6) else 0)
    nodes = doc.get("nodes", [])
    joints = sorted({nodes[j].get("name", "") for s in doc.get("skins", []) for j in s.get("joints", [])})
    size, size_note = _size(doc, bin_)
    mats = doc.get("materials", [])
    return {
        "triangles": tris,
        "materials": len(mats),
        "draw_calls": sum(len(m.get("primitives", [])) for m in doc.get("meshes", [])),
        "node_names": sorted({n.get("name", "") for n in nodes if n.get("name")}),
        "joint_names": joints,
        "clips": sorted({a.get("name", "") for a in doc.get("animations", []) if a.get("name")}),
        "size": size,
        "size_note": size_note,
        "pbr": [m.get("pbrMetallicRoughness", {}) for m in mats],
    }


# ---- PNG (8-bit gray, gray+alpha, RGB, RGBA; not interlaced) ------------------------------------------------------
def read_png(raw):
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    off, idat, w = 8, b"", None
    while off + 8 <= len(raw):
        n, kind = struct.unpack_from(">I4s", raw, off)
        body = raw[off + 8: off + 8 + n]
        if kind == b"IHDR":
            w, h, depth, ctype, _, _, inter = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat += body
        off += 12 + n
    if w is None or depth != 8 or ctype not in (0, 2, 4, 6) or inter:
        raise ValueError("PNG must be 8-bit gray, RGB or with alpha, not interlaced")
    ch = {0: 1, 2: 3, 4: 2, 6: 4}[ctype]
    data, stride, rows, prev = zlib.decompress(idat), w * ch, [], bytearray(w * ch)
    pos = 0
    for _ in range(h):
        f, line = data[pos], bytearray(data[pos + 1: pos + 1 + stride])
        pos += 1 + stride
        for i in range(stride):
            a = line[i - ch] if i >= ch else 0
            b = prev[i]
            c = prev[i - ch] if i >= ch else 0
            if f == 1: line[i] = (line[i] + a) & 255
            elif f == 2: line[i] = (line[i] + b) & 255
            elif f == 3: line[i] = (line[i] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    def px(x, y):
        r = rows[y]; i = x * ch
        if ch == 1: return (r[i], r[i], r[i], 255)
        if ch == 2: return (r[i], r[i], r[i], r[i + 1])
        if ch == 3: return (r[i], r[i + 1], r[i + 2], 255)
        return (r[i], r[i + 1], r[i + 2], r[i + 3])
    return {"w": w, "h": h, "px": px}


def lab(rgb):
    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (lin(c) for c in rgb[:3])
    x, y, z = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(x), f(y), f(z)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def de(a, b):
    return math.dist(a, b)


def sample(img):
    step = max(1, int(math.sqrt(img["w"] * img["h"] / SAMPLE_MAX)))
    return [img["px"](x, y) for y in range(0, img["h"], step) for x in range(0, img["w"], step)]


def mask_of(img):
    """True where the figure is: alpha above 0 when the image has any transparency, else unlike the corner colour."""
    pts = [[img["px"](x, y) for x in range(img["w"])] for y in range(img["h"])]
    has_alpha = any(p[3] < 255 for row in pts for p in row)
    if has_alpha:
        return [[p[3] > 0 for p in row] for row in pts]
    bg = lab(pts[0][0])
    return [[de(lab(p), bg) > 8 for p in row] for row in pts]


def iou(a, b):
    """Masks are compared on the reference's grid; the specimen mask is nearest-neighbour resampled onto it."""
    h, w = len(b), len(b[0])
    ah, aw = len(a), len(a[0])
    inter = union = 0
    for y in range(h):
        for x in range(w):
            p = a[y * ah // h][x * aw // w]
            q = b[y][x]
            inter += p and q
            union += p or q
    return inter / union if union else 0.0


# ---- rules -------------------------------------------------------------------------------------------------------
def check_rules(contract, facts, texture, mask_ref, mask_specimen):
    out = []
    def add(rule, status, detail, **m):
        out.append({"kind": rule["kind"], "key": rule.get("key", "main"), "status": status, "detail": detail, **m})
    for r in contract.get("rules", []):
        k = r["kind"]
        if k == "budget":
            parts = []
            if r.get("triangles_max") is not None: parts.append(("triangles", facts["triangles"], r["triangles_max"]))
            if r.get("draw_calls_max") is not None: parts.append(("draw_calls", facts["draw_calls"], r["draw_calls_max"]))
            bad = [f"{n} {v} > {m}" for n, v, m in parts if v > m]
            if not parts: add(r, UNMEASURED, "no triangle or draw-call limit; texture and download limits are not read here")
            else: add(r, FAIL if bad else PASS, "; ".join(bad) or ", ".join(f"{n} {v} <= {m}" for n, v, m in parts), measured={n: v for n, v, _ in parts})
        elif k == "rig":
            miss = []
            names = set(facts["joint_names"]) | set(facts["node_names"])
            if r.get("skeleton") and r["skeleton"] not in names: miss.append(f"skeleton {r['skeleton']}")
            if r.get("head_socket") and r["head_socket"] not in names: miss.append(f"head socket {r['head_socket']}")
            miss += [f"clip {c}" for c in r.get("required_clips", []) if c not in facts["clips"]]
            add(r, FAIL if miss else PASS, ("missing " + ", ".join(miss)) if miss else "skeleton, head socket and clips present")
        elif k == "dimension":
            if r.get("units") != "m":
                add(r, UNMEASURED, "only metre bounds on width, height, depth are read from a GLB"); continue
            if not facts["size"]:
                add(r, UNMEASURED, facts.get("size_note") or "size not read"); continue
            got = {n: facts["size"][n] for n in r["bounds"] if n in facts["size"]}
            if not got: add(r, UNMEASURED, "no bound names width, height or depth"); continue
            bad = [f"{n} {v:.3f} outside {r['bounds'][n]}" for n, v in got.items() if not r["bounds"][n][0] <= v <= r["bounds"][n][1]]
            add(r, FAIL if bad else PASS, "; ".join(bad) or "within bounds", measured={n: round(v, 4) for n, v in got.items()})
        elif k == "material":
            lo_r, hi_r = r.get("roughness", [0, 1]); lo_m, hi_m = r.get("metalness", [0, 1])
            bad = []
            for i, p in enumerate(facts["pbr"]):
                ro, me = p.get("roughnessFactor", 1.0), p.get("metallicFactor", 1.0)
                if not lo_r <= ro <= hi_r: bad.append(f"material {i} roughness {ro}")
                if not lo_m <= me <= hi_m: bad.append(f"material {i} metalness {me}")
            if texture and (texture["w"] > r["texture_px_max"] or texture["h"] > r["texture_px_max"]):
                bad.append(f"texture {texture['w']}x{texture['h']} > {r['texture_px_max']}")
            add(r, FAIL if bad else PASS, "; ".join(bad) or "factors and texture size within range", measured={"materials": facts["materials"]})
        elif k == "palette":
            if not texture: add(r, UNMEASURED, "no texture or screenshot given"); continue
            sw = [lab(hex_rgb(s["hex"])) for s in r["swatches"]]
            bad_hex = [lab(hex_rgb(h)) for h in r.get("forbidden_hex", [])]
            pts = [p for p in sample(texture) if p[3] > 0]
            if not pts: add(r, UNMEASURED, "texture has no visible pixels"); continue
            near = sum(1 for p in pts if min(de(lab(p), s) for s in sw) <= r["delta_e_max"])
            forb = sum(1 for p in pts if any(de(lab(p), f) <= r["delta_e_max"] for f in bad_hex))
            cov = near / len(pts)
            ok = cov >= PALETTE_COVERAGE_FLOOR and not forb
            add(r, PASS if ok else FAIL, f"{cov:.0%} of {len(pts)} sampled pixels within dE {r['delta_e_max']} of a swatch; {forb} on a forbidden colour",
                measured={"coverage": round(cov, 4), "forbidden": forb, "sampled": len(pts)})
        elif k == "silhouette":
            if r.get("iou_floor") is None: add(r, UNMEASURED, "no mask check declared; ratios and negative traits are a look, not a byte check"); continue
            if not (mask_ref and mask_specimen): add(r, UNMEASURED, "needs both a reference mask and a specimen silhouette"); continue
            v = iou(mask_specimen, mask_ref)
            add(r, PASS if v >= r["iou_floor"] else FAIL, f"iou {v:.3f} against floor {r['iou_floor']}", measured={"iou": round(v, 4)})
        else:
            add(r, UNMEASURED, f"unknown rule kind {k}")
    return out


def sign(key, body):
    if not isinstance(key, bytes) or len(key) < 32:
        raise ValueError("box receipt key unavailable")
    return dict(body, mac=hmac.new(key, canon(body), "sha256").hexdigest())


def run(contract, glb_raw, texture_raw=None, mask_raw=None, key=None, now=None):
    facts = glb_facts(*read_glb_chunks(glb_raw))
    texture = read_png(texture_raw) if texture_raw else None
    ref = mask_of(read_png(mask_raw)) if mask_raw else None
    # the specimen silhouette is the texture's own mask when it is a render or screenshot; a UV atlas gives no silhouette
    spec = mask_of(texture) if texture and mask_raw else None
    results = check_rules(contract, facts, texture, ref, spec)
    body = {
        "schema": "conformance-receipt/1",
        "contractId": contract.get("contract_id"), "contractVersion": contract.get("version"),
        "glbSha256": sha256(glb_raw), "textureSha256": sha256(texture_raw) if texture_raw else None,
        "maskSha256": sha256(mask_raw) if mask_raw else None,
        "results": results, "ok": bool(results) and all(r["status"] == PASS for r in results),
        "capturedAt": int(time.time() if now is None else now),
    }
    return sign(key, body)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--contract", required=True); ap.add_argument("--glb", required=True)
    ap.add_argument("--texture"); ap.add_argument("--mask"); ap.add_argument("--out", required=True); ap.add_argument("--key-file")
    a = ap.parse_args(argv)
    key = open(a.key_file, "rb").read().strip() if a.key_file else os.environ.get("BOX_RECEIPT_KEY", "").encode()
    rd = lambda p: open(p, "rb").read() if p else None
    rec = run(json.load(open(a.contract)), rd(a.glb), rd(a.texture), rd(a.mask), key)
    json.dump(rec, open(a.out, "w"), indent=1, sort_keys=True)
    for r in rec["results"]: print(f"{r['status']:10} {r['kind']}:{r['key']} {r['detail']}")
    print("ok" if rec["ok"] else "NOT ok")
    return 0 if rec["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
