"""Inventory direct queue references; never interpret inventory as authorization proof."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess

PATTERN = re.compile(r"\bworkTicket\b|\bwork_tickets\b", re.I)
EXTENSIONS = {".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cts", ".cjs", ".py", ".sql", ".prisma"}

def census(root):
    files = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).decode().split("\0")
    entries = []
    for name in sorted(set(files)):
        path = root / name
        if path.suffix not in EXTENSIONS or path.is_symlink() or not path.is_file():
            continue
        source = path.read_text(encoding="utf-8")
        matches = [{"line": i, "text": line.strip()} for i, line in enumerate(source.splitlines(), 1) if PATTERN.search(line)]
        if matches:
            entries.append({"path": name, "sha256": hashlib.sha256(source.encode()).hexdigest(), "matches": matches})
    return entries

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=pathlib.Path, default=pathlib.Path.cwd())
    p.add_argument("--review", type=pathlib.Path, help="JSON mapping paths to sha256 and explicit classification")
    args = p.parse_args()
    entries = census(args.root.resolve())
    review = json.loads(args.review.read_text()) if args.review else {}
    allowed = {"ordinary", "execution", "schema", "test", "tooling"}
    pending = []
    for entry in entries:
        r = review.get(entry["path"], {})
        if r.get("sha256") != entry["sha256"] or r.get("classification") not in allowed or not str(r.get("rationale", "")).strip():
            pending.append(entry["path"])
    print(json.dumps({"entries": entries, "pending": pending, "stale": sorted(set(review)-{e["path"] for e in entries})}, indent=2))
    return int(bool(pending or set(review)-{e["path"] for e in entries})) if args.review else 0

if __name__ == "__main__":
    raise SystemExit(main())
