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
    if len(raw) < 20 or raw[:4] != b"glTF":
        raise ValueError("not a GLB")
    off, doc = 12, None
    while off + 8 <= len(raw):
        n, kind = struct.unpack_from("<I4s", raw, off)
        if kind == b"JSON":
            doc = json.loads(raw[off + 8: off + 8 + n].decode("utf8"))
            break
        off += 8 + n
    if doc is None:
        raise ValueError("GLB has no JSON chunk")
    return doc


def glb_facts(doc):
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
    mn, mx = None, None
    for m in doc.get("meshes", []):
        for p in m.get("primitives", []):
            a = acc[p["attributes"]["POSITION"]]
            if "min" in a and "max" in a:
                mn = a["min"] if mn is None else [min(x, y) for x, y in zip(mn, a["min"])]
                mx = a["max"] if mx is None else [max(x, y) for x, y in zip(mx, a["max"])]
    mats = doc.get("materials", [])
    return {
        "triangles": tris,
        "materials": len(mats),
        "draw_calls": sum(len(m.get("primitives", [])) for m in doc.get("meshes", [])),
        "node_names": sorted({n.get("name", "") for n in nodes if n.get("name")}),
        "joint_names": joints,
        "clips": sorted({a.get("name", "") for a in doc.get("animations", []) if a.get("name")}),
        "size": None if mn is None else {"width": mx[0] - mn[0], "height": mx[1] - mn[1], "depth": mx[2] - mn[2]},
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
            if r.get("units") != "m" or not facts["size"]:
                add(r, UNMEASURED, "only metre bounds on width, height, depth are read from a GLB"); continue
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
    facts = glb_facts(read_glb(glb_raw))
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
