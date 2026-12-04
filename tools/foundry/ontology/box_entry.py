"""Candidate Box entry point; does not authorize or submit jobs.

The Box contract stores argv with the job. Only use this transport for data
approved for that visibility. Runtime and release authorization remain the
responsibility of the trusted supervisor.
"""
import base64
import binascii
import json
import sys
from pathlib import Path

MAX_ENCODED = 4096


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


def main(argv):
    if len(argv) != 1:
        return 2
    try:
        raw = decode_arg(argv[0])
    except ValueError:
        return 2
    # -I removes the script directory; only this fixed sibling directory is added.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from handler import run
    print(json.dumps(run(raw), sort_keys=True, allow_nan=False))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
