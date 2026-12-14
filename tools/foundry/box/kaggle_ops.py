#!/usr/bin/python3
"""Fixed Kaggle operator helper. Install root-owned; execute as dedicated bars-kaggle user."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path("/var/lib/bars-kaggle")
RECIPE = "hoe-motion-extraction-001"
STAGE = Path("/opt/bars-kaggle/recipes") / RECIPE
CLI = "/opt/kaggle-env/bin/kaggle"
FILES = {"hoe.json", "hoe.fused.json", "hoe-overlay.mp4", "hoe-original.mp4", "extraction-receipt.json"}
OUTPUT_KERNEL = "wendellbritt/calrunia-hoe-extraction-001/2"
CHUNK = 24000

def invoke(args):
    if len(args) == 1 and args[0] == "quota":
        command = ["quota"]
    else:
        if len(args) < 2 or args[1] != RECIPE:
            raise ValueError("unknown recipe")
        verb = args[0]
        out = ROOT / "output" / RECIPE
        if verb == "chunk" and len(args) == 4:
            name, offset = args[2], int(args[3])
            if name not in FILES or not 0 <= offset <= 64*1024*1024:
                raise ValueError("invalid chunk")
            p = out / name
            if p.is_symlink() or not p.is_file():
                raise ValueError("output unavailable")
            with p.open("rb") as f:
                f.seek(offset)
                data = f.read(CHUNK)
            return {"ok": True, "file": name, "offset": offset, "size": p.stat().st_size,
                    "sha256": hashlib.sha256(data).hexdigest(), "base64": base64.b64encode(data).decode()}
        if len(args) != 2:
            raise ValueError("invalid arguments")
        if verb in ("submit", "status"):
            meta = json.loads((STAGE / "kernel-metadata.json").read_text())
            kid = meta["id"]
            if not re.fullmatch(r"[A-Za-z0-9_-]+/hoe-motion-extraction-001", kid):
                raise ValueError("invalid configured kernel")
            if meta.get("is_private") is not True or meta.get("enable_gpu") is not False:
                raise ValueError("expected private CPU recipe")
        if verb == "submit":
            command = ["kernels", "push", "-p", str(STAGE), "--timeout", "1800"]
        elif verb == "status":
            command = ["kernels", "status", kid]
        elif verb == "output":
            out.mkdir(parents=True, exist_ok=True)
            command = ["kernels", "output", OUTPUT_KERNEL, "-p", str(out), "-o"]
        else:
            raise ValueError("unknown operation")
    r = subprocess.run([CLI, *command], env={"HOME": str(ROOT), "PATH": "/usr/bin:/bin", "LANG": "C"},
                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                       text=True, timeout=120 if args[0] == "output" else 8, check=False)
    # Only known status words and quota lines leave the host, never arbitrary CLI diagnostics.
    if r.returncode:
        return {"ok": False, "exit": r.returncode}
    if args[0] == "status":
        m = re.search(r"\b(complete|completed|running|queued|error|failed|cancelled|canceled)\b", r.stdout, re.I)
        return {"ok": True, "status": m.group(0).lower() if m else "unknown"}
    if args[0] == "quota":
        lines = [s for s in r.stdout.splitlines() if re.fullmatch(r"[A-Za-z0-9 .:/|+\-]{1,160}", s) and re.search(r"GPU|TPU|remaining|used|total|refresh", s, re.I)]
        return {"ok": True, "quota": lines}
    return {"ok": True, "operation": args[0]}

def main():
    try:
        if os.geteuid() == 0:
            raise ValueError("unprivileged helper required")
        result = invoke(sys.argv[1:])
    except subprocess.TimeoutExpired:
        result = {"ok": False, "error": "timeout; reconcile status before resubmitting"}
    except (OSError, ValueError, KeyError):
        result = {"ok": False, "error": "invalid request or host configuration"}
    print(json.dumps(result))
    return 0 if result["ok"] else 1

if __name__ == "__main__":
    sys.exit(main())
