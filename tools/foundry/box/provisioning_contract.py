"""Unprivileged provisioning request boundary. No caller-controlled shell or paths."""
import re
import hashlib
import json

RECIPES={('node-development','first-light-002')}
FIELDS={'instrument','recipe','revision','idempotencyKey'}

def validate(raw):
    if type(raw) is not dict or set(raw)!=FIELDS or any(type(v) is not str for v in raw.values()):
        raise ValueError('invalid provisioning request fields')
    if (raw['instrument'],raw['recipe']) not in RECIPES:
        raise ValueError('unknown instrument or recipe')
    if not re.fullmatch('[a-f0-9]{40}',raw['revision']):
        raise ValueError('exact revision required')
    if not re.fullmatch('[A-Za-z0-9_-]{16,128}',raw['idempotencyKey']):
        raise ValueError('invalid idempotency key')
    return dict(raw)

def fingerprint(raw):
    return hashlib.sha256(json.dumps(validate(raw),sort_keys=True,separators=(',',':')).encode()).hexdigest()
