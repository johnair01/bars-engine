"""
copy_scan_live.py: the pure half of `copy-scan.py --live` and `--check-bytes`.

Why a second file: the first --live (#1295) pulled each page, ran the repo scanner on the raw bytes and printed what
matched. It had four faults, found on 2026-12-08 when the 28-entry manifest reported 27 pages:

  1. A page that did not load, or that was not a game page at all (a redirect stub, a JSON body, an error page),
     printed as one more hit or, worse, as a clean page. A copy finding and a fetch failure are different facts.
  2. The scanner read implementation strings (CSS, selectors, file names) and hidden markup as if a player read them,
     and printed one sentence twice, once from the quoted string and once from the flattened tag text.
  3. Source attribution was a line number that was `jsx` for half the hits. Route plus line plus a short hash of the
     sentence is stable across reruns, so a thread can say "patreon-demo:79:3fa9c1d2 is fixed".
  4. Nothing checked the bytes about to be published. A truncated or mis-encoded file went live and was read after.

Every function here takes strings or bytes and returns data, so tests/test_copy_scan_live.py runs without a network.
"""
import hashlib
import html
import json
import re
from html.parser import HTMLParser

SKIP_TEXT = {"style", "template", "noscript", "head_other", "svg"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
HIDDEN_STYLE = re.compile(r"display\s*:\s*none|visibility\s*:\s*hidden", re.I)

# A quoted string inside <script> that is code, not words a player reads.
CODE_STRING = re.compile(
    r"[{};]|=>|\bfunction\b|\breturn\b|\bvar\s|\bconst\s|^\s*[.#\[>*]|\w\(\)|[\w-]+\s*:\s*[#\w.%()-]+\s*;"
    r"|^https?:|^/|\.(?:js|css|png|jpe?g|webp|glb|json|mp3|ogg|svg)\b|^[\w./:#-]+$|[A-Za-z]+_[A-Za-z_]+|\$\{")
STRING = [re.compile(r"'([^'\\\n]*(?:\\.[^'\\\n]*)*)'"), re.compile(r'"([^"\\\n]*(?:\\.[^"\\\n]*)*)"'),
          re.compile(r"`([^`$\\\n]*(?:\\.[^`$\\\n]*)*)`")]
TAG = re.compile(r"<[^>]+>")
ERROR_TITLE = re.compile(r"\b(?:404|403|500|502|503|not found|forbidden|error|bad gateway|unavailable)\b", re.I)


def norm(s):
    return re.sub(r"\s+", " ", html.unescape(TAG.sub(" ", s))).strip()


def source_id(route, line, sentence):
    """route:line:hash. The hash is of the normalized sentence, so a moved line keeps its tail."""
    return f"{route}:{line}:{hashlib.sha1(norm(sentence).lower().encode()).hexdigest()[:8]}"


# ---- bytes and responses -------------------------------------------------------------------------------------------

def validate_bytes(raw):
    """Return a list of faults in bytes about to be published (or just fetched). Empty list = fit to publish."""
    faults = []
    if not raw or not raw.strip():
        return ["empty file"]
    if raw.startswith(b"\xef\xbb\xbf"):
        faults.append("starts with a byte-order mark")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as e:
        return faults + [f"not valid UTF-8 (byte {e.start})"]
    if "\x00" in text:
        faults.append("contains NUL bytes")
    if "�" in text:
        faults.append("contains U+FFFD, a character that was already lost in a bad decode")
    head = text.lstrip("﻿ \t\r\n")[:200].lower()
    if not (head.startswith("<!doctype html") or head.startswith("<html")):
        faults.append("does not start with <!doctype html> or <html>")
    if "</html>" not in text.lower():
        faults.append("no closing </html>: the file looks cut off")
    t = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
    if t and ERROR_TITLE.search(t.group(1)) and len(text) < 4000:
        faults.append(f"short page titled {norm(t.group(1))[:40]!r} reads as an error page")
    r = _Reader()
    r.feed(text)
    r.close()
    if r.in_script:
        faults.append("a <script> never closes, so the browser would swallow the rest of the page")
    return faults


def classify(status, ctype, raw):
    """(kind, reason). kind: game | fetch-failed | non-game. A game page still needs copy to be one (see scan_page)."""
    if status is None:
        return "fetch-failed", reason_or(raw, "no response")
    if status != 200:
        return "fetch-failed", f"HTTP {status}"
    if "html" not in (ctype or "").lower():
        return "non-game", f"content-type {ctype or 'missing'}, not HTML"
    faults = validate_bytes(raw)
    if faults:
        return "non-game", "; ".join(faults)
    return "game", ""


def reason_or(raw, default):
    return raw.decode("utf-8", "replace")[:80] if isinstance(raw, (bytes, bytearray)) and raw else default


# ---- extracting what a player reads -------------------------------------------------------------------------------

class _Reader(HTMLParser):
    """Collect (line, text, where). where: visible | hidden | script. Style, template, noscript and svg text is dropped."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.segs = []
        self.stack = []          # (tag, hidden, skip)
        self.in_script = False
        self.script_line = 0
        self.skipped = 0

    def _flags(self):
        return any(h for _, h, _ in self.stack), any(s for _, _, s in self.stack)

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        a = dict(attrs)
        hidden = ("hidden" in a or a.get("aria-hidden") == "true" or bool(HIDDEN_STYLE.search(a.get("style") or ""))
                  or a.get("type") == "hidden")
        if tag == "script":
            self.in_script = True
            self.script_line = self.getpos()[0]
        self.stack.append((tag, hidden, tag in SKIP_TEXT))

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_script = False
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self.in_script:
            self._script(data)
            return
        hidden, skip = self._flags()
        t = norm(data)
        if not t:
            return
        if skip:
            self.skipped += 1
            return
        self.segs.append((self.getpos()[0], t, "hidden" if hidden else "visible"))

    def _script(self, body):
        base = self.script_line
        for i, line in enumerate(body.split("\n")):
            if line.lstrip().startswith("//"):
                continue
            for pat in STRING:
                for m in pat.finditer(line):
                    raw = m.group(1).replace("\\'", "'").replace('\\"', '"').replace("\\`", "`")
                    if "<" in raw and ">" in raw:        # markup built in script: the player reads its text nodes
                        raw = norm(raw)
                    elif CODE_STRING.search(raw):
                        self.skipped += 1
                        continue
                    t = norm(raw)
                    if len(t.split()) >= 4:
                        self.segs.append((base + i, t, "script"))
                    elif t:
                        self.skipped += 1


def extract(text):
    """Return (segments, skipped_count)."""
    r = _Reader()
    r.feed(text)
    r.close()
    return r.segs, r.skipped


# ---- scanning one page --------------------------------------------------------------------------------------------

def scan_page(route, raw, scan_text, allow, status=200, ctype="text/html; charset=utf-8", url=""):
    """One per-route receipt. `scan_text(text, allow)` is copy-scan's, returning [(label, sentence)]."""
    kind, reason = classify(status, ctype, raw)
    rec = {"route": route, "url": url, "status": status, "content_type": ctype, "bytes": len(raw or b""),
           "sha256": hashlib.sha256(raw or b"").hexdigest()[:16], "kind": kind, "reason": reason,
           "visible_segments": 0, "hidden_segments": 0, "skipped_implementation": 0,
           "findings": [], "hidden_findings": []}
    if kind != "game":
        return rec
    segs, skipped = extract(raw.decode("utf-8"))
    rec["skipped_implementation"] = skipped
    copy = [s for s in segs if s[2] != "hidden"]
    rec["visible_segments"] = len(copy)
    rec["hidden_segments"] = len(segs) - len(copy)
    if not any(len(t.split()) >= 4 for _, t, _ in copy):
        rec["kind"], rec["reason"] = "non-game", "no player copy (a redirect, loader or empty shell)"
        return rec
    seen = set()
    for line, text, where in segs:
        bucket = "hidden_findings" if where == "hidden" else "findings"
        for label, s in scan_text(text, allow):
            key = (norm(s).lower(), label)
            if key in seen:
                continue
            seen.add(key)
            rec[bucket].append({"id": source_id(route, line, s), "line": line, "where": where, "label": label,
                                "sentence": norm(s)[:200]})
    return rec


def check_bytes(route, raw, scan_text, allow):
    """The pre-publication gate: byte faults first, then the same scan a live page gets."""
    faults = validate_bytes(raw)
    if faults:
        return {"route": route, "kind": "invalid-bytes", "reason": "; ".join(faults), "faults": faults,
                "bytes": len(raw or b""), "sha256": hashlib.sha256(raw or b"").hexdigest()[:16],
                "visible_segments": 0, "hidden_segments": 0, "skipped_implementation": 0,
                "findings": [], "hidden_findings": []}
    rec = scan_page(route, raw, scan_text, allow, url="(candidate bytes)")
    rec["faults"] = []
    return rec


def failures(recs):
    """(fetch_or_non_game, copy_findings) counts: the two facts the old --live added together."""
    bad = sum(1 for r in recs if r["kind"] != "game")
    return bad, sum(len(r["findings"]) for r in recs)


def format_receipt(recs):
    out = [f"{'route':44} {'kind':12} {'copy':>5} {'hidden':>6} {'skipped':>7}  sha256/16"]
    for r in recs:
        out.append(f"{r['route'][:44]:44} {r['kind']:12} {len(r['findings']):>5} {len(r['hidden_findings']):>6} "
                   f"{r['skipped_implementation']:>7}  {r['sha256']}" + (f"  [{r['reason'][:70]}]" if r["reason"] else ""))
    for r in recs:
        for f in r["findings"]:
            out.append(f"  {f['id']} [{f['label']}] ({f['where']}) {f['sentence'][:150]}")
    bad, n = failures(recs)
    out.append(f"\n{len(recs)} routes: {len(recs) - bad} game pages, {bad} fetch-failed or non-game; {n} copy findings "
               f"(+{sum(len(r['hidden_findings']) for r in recs)} in hidden text, not counted).")
    return "\n".join(out)


def to_json(recs):
    return json.dumps(recs, indent=1, ensure_ascii=False)
