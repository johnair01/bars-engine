import sys, json, base64, hashlib, re
src, out = sys.argv[1], sys.argv[2]
t = open(src).read()
try:
    j = json.loads(t)
    if isinstance(j, list): j = json.loads(j[0]["text"])
except Exception:
    j = None
keys = list(j.keys()) if isinstance(j, dict) else None
print("keys", keys)
b64 = None
if isinstance(j, dict):
    for k, v in j.items():
        if isinstance(v, str) and len(v) > 100000: b64 = v; print("field", k)
    print({k: (v if not (isinstance(v, str) and len(v) > 300) else len(v)) for k, v in j.items()})
if b64 is None:
    m = re.search(r'[A-Za-z0-9+/=]{100000,}', t); b64 = m.group(0)
raw = base64.b64decode(b64)
open(out, "wb").write(raw)
print(out, len(raw), hashlib.sha256(raw).hexdigest())
