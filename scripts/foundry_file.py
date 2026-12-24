#!/usr/bin/env python3
"""Deposit or fetch a big file through the Foundry bridge (/api/board/foundry-files).

  foundry_file.py put <file> --research <id> --title T --source S --classification C [--type application/zip]
  foundry_file.py get <foundry-file-id> <out file>

COUNCIL_MENU_TOKEN is read from the environment (the cloud proxy injects it for bars-engine.vercel.app). Set
FOUNDRY_BASE to point at another host, e.g. a local dev server.
"""
import argparse, hashlib, json, mimetypes, os, sys, urllib.request

BASE = os.environ.get("FOUNDRY_BASE", "https://bars-engine.vercel.app").rstrip("/") + "/api/board/foundry-files"
CHUNK = 4 * 1024 * 1024 - 1024


def call(url, data=None, ctype="application/octet-stream"):
    headers = {"Content-Type": ctype}
    tok = os.environ.get("COUNCIL_MENU_TOKEN")
    if tok:
        headers["Authorization"] = "Bearer " + tok
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers)) as r:
        return r.read()


def put(a):
    raw = open(a.file, "rb").read()
    whole = hashlib.sha256(raw).hexdigest()
    shas = []
    for i in range(0, len(raw), CHUNK):
        part = raw[i:i + CHUNK]
        sha = hashlib.sha256(part).hexdigest()
        call(f"{BASE}?chunk=1&sha={sha}", part)
        shas.append(sha)
        print(f"chunk {len(shas)} {sha[:12]} ok", file=sys.stderr)
    typ = a.type or mimetypes.guess_type(a.file)[0] or "application/octet-stream"
    rec = dict(researchId=a.research, title=a.title, source=a.source, classification=a.classification,
               name=os.path.basename(a.file), type=typ, sha=whole, chunks=shas)
    print(call(f"{BASE}?finalize=1", json.dumps(rec).encode(), "application/json").decode())


def get(a):
    rec = json.loads(call(f"{BASE}?file={a.id}"))
    h, out = hashlib.sha256(), open(a.out, "wb")
    for n in range(len(rec["chunks"])):
        part = call(f"{BASE}?file={a.id}&part={n}")
        h.update(part)
        out.write(part)
    out.close()
    if h.hexdigest() != rec["file"]["sha"]:
        sys.exit("hash mismatch after download")
    print(f"{a.out}: {rec['file']['size']} bytes, sha256 {h.hexdigest()} verified")


p = argparse.ArgumentParser()
s = p.add_subparsers(required=True)
x = s.add_parser("put"); x.set_defaults(fn=put)
x.add_argument("file")
for k in ("research", "title", "source", "classification"):
    x.add_argument("--" + k, required=True)
x.add_argument("--type")
y = s.add_parser("get"); y.set_defaults(fn=get)
y.add_argument("id"); y.add_argument("out")
a = p.parse_args()
a.fn(a)
