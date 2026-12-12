"""Bounded stream collection; independent of transport and container backend."""
import hashlib
import json

class StreamEvidence:
    def __init__(self, limit=65536, tail_limit=0):
        if type(limit) is not int or not 1 <= limit <= 1048576:
            raise ValueError("invalid stream limit")
        if type(tail_limit) is not int or not 0 <= tail_limit <= 8192:
            raise ValueError('invalid tail limit')
        self.limit = limit
        self.tail_limit = tail_limit
        self.tail = bytearray()
        self.prefix = bytearray()
        self.total = 0
        self.digest = hashlib.sha256()

    def feed(self, chunk):
        if not isinstance(chunk, bytes):
            raise TypeError("bytes required")
        self.total += len(chunk)
        self.digest.update(chunk)
        self.prefix.extend(chunk[:max(0,self.limit-len(self.prefix))])
        if self.tail_limit:
            self.tail = (self.tail + chunk[-self.tail_limit:])[-self.tail_limit:]

    def snapshot(self):
        result = dict(text=self.prefix.decode("utf-8", errors="replace"),
                    bytes=self.total, capturedBytes=len(self.prefix),
                    truncated=self.total>len(self.prefix),
                    sha256=self.digest.hexdigest())

def seal_receipt(body):
    if "receiptSha256" in body:
        raise ValueError("already sealed")
    encoded = json.dumps(body, sort_keys=True, separators=(",",":"), ensure_ascii=True, allow_nan=False)
    return dict(json.loads(encoded), receiptSha256=hashlib.sha256(encoded.encode()).hexdigest())
