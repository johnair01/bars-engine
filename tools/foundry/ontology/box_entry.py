"""Candidate Box entry point; does not authorize or submit jobs.

The Box contract stores argv with the job. Only use this transport for data
approved for that visibility. Runtime and release authorization remain the
responsibility of the trusted supervisor.
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import stat
import sys
from pathlib import Path

MAX_ENCODED = 4096
MAX_STAGED = 65536
# Candidate mount contract; the current Box supervisor does not provide it yet.
STAGED_INPUT = '/run/foundry-input/ontology-input.json'


def decode_arg(value):
    if not isinstance(value, str) or not 0 < len(value) <= MAX_ENCODED:
        raise ValueError('invalid payload size')
    try:
        raw = base64.b64decode(value.encode('ascii'), validate=True)
    except (ValueError, UnicodeError, binascii.Error) as exc:
        raise ValueError('invalid payload encoding') from exc
    if base64.b64encode(raw).decode('ascii') != value:
        raise ValueError('noncanonical payload encoding')
    return raw


def read_staged(path, expected):
    if not isinstance(expected, str) or not re.fullmatch(r'[a-f0-9]{64}', expected):
        raise ValueError('invalid artifact digest')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_STAGED:
            raise ValueError('invalid staged input')
        raw = source.read(MAX_STAGED + 1)
    if len(raw) != info.st_size or not hmac.compare_digest(hashlib.sha256(raw).hexdigest(), expected):
        raise ValueError('staged input integrity')
    return raw


def main(argv):
    try:
        if len(argv) == 1:
            raw = decode_arg(argv[0])
        elif len(argv) == 2 and argv[0] == '--staged-sha256':
            raw = read_staged(STAGED_INPUT, argv[1])
        else:
            return 2
    except (OSError, ValueError):
        return 2
    # -I removes the script directory; only this fixed sibling directory is added.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from handler import run
    print(json.dumps(run(raw), sort_keys=True, allow_nan=False))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
