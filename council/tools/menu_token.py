#!/usr/bin/env python3
"""Find COUNCIL_MENU_TOKEN wherever this machine keeps it, so a new chat needs no paste.

Wendell, 2026-11-10: "we need to figure out a way to get that token into new chats." A fresh chat has no
`COUNCIL_MENU_TOKEN` in its environment unless an egress proxy injects one, and a fresh workspace has no
`council-token.txt`. The key does sit in one place on his Mac already (`docs/token-rotation.md`, Step 0), and this
reads it.

Resolution order, first non-empty wins:
  1. COUNCIL_MENU_TOKEN in the environment (a proxy-injected session, or an explicit export)
  2. the macOS Keychain item `council-menu-token` (service), account `$USER`
  3. ~/.council-menu-key, the private file token rotation already writes
  4. council-token.txt in this repo, or in the current directory (a hand-off workspace)

Nothing here prints the key. `--check` sends each source it can find to bars-engine's /api/council/token-check,
which answers with lengths and 8-character fingerprints, never the key (bars-engine #422, #423).

  python3 council/tools/menu_token.py --check      # which source works, safe to paste in chat
  python3 council/tools/menu_token.py --source     # the first source that has a key, never the value
  python3 council/tools/menu_token.py --set        # paste once; writes ~/.council-menu-key at 0600
  python3 council/tools/menu_token.py --set --keychain   # also store it in the Keychain

The egress proxy still injects the header in a Claude session, so an empty answer is not an error. A script sends the
header only when this finds a key; without one, bars-engine answers 401 and the message names this tool.
"""
import argparse
import getpass
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = os.environ.get("BARS_ENGINE_URL", "https://bars-engine.vercel.app").rstrip("/")
KEYCHAIN_SERVICE = "council-menu-token"
KEY_FILE = ".council-menu-key"
HEX = re.compile(r"^[A-Za-z0-9_-]{16,}$")


def keychain_get():
    """The Keychain item's password, or '' on a machine without one (or without the security tool)."""
    if sys.platform != "darwin":
        return ""
    r = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
                       capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def keychain_set(token):
    """Store the key through `security -i`, which reads the command on stdin so the key never shows in `ps`."""
    if not HEX.match(token):
        sys.exit("that key has characters the Keychain command cannot carry; it was written to ~/.council-menu-key only")
    command = f'add-generic-password -U -s {KEYCHAIN_SERVICE} -a {getpass.getuser()} -w {token}\n'
    r = subprocess.run(["security", "-i"], input=command, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"security refused the Keychain write: {(r.stderr or r.stdout).strip()[:200]}")


def file_key(path):
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def candidates(root=None):
    """(source, key) pairs in resolution order; a source with no key is skipped, not yielded."""
    env = os.environ.get("COUNCIL_MENU_TOKEN", "").strip()
    if env:
        yield "environment", env
    kc = keychain_get()
    if kc:
        yield "keychain", kc
    home = file_key(Path.home() / KEY_FILE)
    if home:
        yield "~/" + KEY_FILE, home
    root = Path(root) if root else ROOT
    for path in (root / "council-token.txt", Path.cwd() / "council-token.txt"):
        key = file_key(path)
        if key:
            yield str(path), key


def resolve(root=None):
    """The key, or '' when this machine has none. Never raises on a missing source."""
    for _, key in candidates(root):
        return key
    return ""


def source(root=None):
    """The name of the first source that has a key, or 'none'."""
    for name, _ in candidates(root):
        return name
    return "none"


def check(root=None):
    """Ask bars-engine about each source it has. Prints fingerprints, never keys."""
    found = list(candidates(root))
    if not found:
        print("no local key. If this chat has an egress proxy, bars-engine already receives one; otherwise run "
              "python3 council/tools/menu_token.py --set once on this machine.")
        return 1
    worst = 0
    for name, key in found:
        req = urllib.request.Request(f"{BASE}/api/council/token-check", headers={"Authorization": f"Bearer {key}"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = json.loads(r.read().decode())
            ok = body.get("ok") if isinstance(body, dict) else None
            print(f"{name}: {'ok' if ok else 'answered'}: {json.dumps(body, sort_keys=True)[:400]}")
            if ok is False:
                worst = 1
        except urllib.error.HTTPError as e:
            print(f"{name}: HTTP {e.code}: {e.read().decode()[:200]}")
            worst = 1 if e.code in (401, 403) else worst
        except urllib.error.URLError as e:
            print(f"{name}: unreachable: {e.reason}")
            worst = 1
    if len(found) > 1:
        print("more than one source answers; the first one above is the one the scripts use.")
    return worst


def write_key(path, token):
    """Write the key at 0600 in one atomic step; a partial file never exists."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".menu-key-")
    try:
        os.write(fd, (token + "\n").encode())
        os.fchmod(fd, 0o600)
        os.close(fd)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="ask bars-engine about each key this machine has")
    ap.add_argument("--source", action="store_true", help="name the source the scripts will use, never the key")
    ap.add_argument("--set", action="store_true", help="prompt once and write ~/.council-menu-key at 0600")
    ap.add_argument("--keychain", action="store_true", help="with --set, also store the key in the Keychain")
    a = ap.parse_args(argv[1:])
    if a.set:
        token = getpass.getpass("paste COUNCIL_MENU_TOKEN, then Enter: ").strip()
        if not token:
            sys.exit("nothing pasted; the key is unchanged")
        path = Path.home() / KEY_FILE
        write_key(path, token)
        print(f"wrote {path} at 0600")
        if a.keychain:
            keychain_set(token)
            print(f"stored {KEYCHAIN_SERVICE} in the Keychain")
        return 0
    if a.check:
        return check()
    if a.source:
        print(source())
        return 0
    print(source())
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
