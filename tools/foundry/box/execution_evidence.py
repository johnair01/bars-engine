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
        if self.tail_limit and result['truncated']:
            result['tailText']=self.tail.decode('utf-8',errors='replace')
            result['tailCapturedBytes']=len(self.tail)
        return result

def seal_receipt(body):
    if "receiptSha256" in body:
        raise ValueError("already sealed")
    encoded = json.dumps(body, sort_keys=True, separators=(",",":"), ensure_ascii=True, allow_nan=False)
    return dict(json.loads(encoded), receiptSha256=hashlib.sha256(encoded.encode()).hexdigest())

def browser_artifacts(workspace, limit=384*1024):
    """Copy bounded original evidence into the existing receipt, after container cleanup.
    No arbitrary paths, symlinks, special files or unbounded reads. Oversize is explicit.
    """
    import base64
    import os
    import stat
    from pathlib import Path
    root=Path(workspace)/'.local-dev'/'foundry'/'box-first-spark'
    result=dict(status='missing',files=[],omitted=[])
    def directory(p):
        return p.is_dir() and not p.is_symlink() and p.resolve()==p
    if not all(directory(p) for p in (root.parent.parent,root.parent,root)):
        return result
    attempts=[]
    with os.scandir(root) as scan:
        for entry in scan:
            if len(attempts)>=2:
                return dict(status='ambiguous',files=[],omitted=[])
            if not entry.name.startswith('attempt-') or not entry.is_dir(follow_symlinks=False):
                return dict(status='invalid',files=[],omitted=[])
            attempts.append(Path(entry.path))
    if len(attempts)!=1:
        return result
    attempt=attempts[0]
    paths=[attempt/n for n in ('job.json','receipt.json','manifest.json')]
    shots=attempt/'shots'
    if directory(shots):
        with os.scandir(shots) as scan:
            for index,entry in enumerate(scan):
                if index>=32:
                    result['omitted'].append('shot-count-limit')
                    break
                if entry.name.endswith('.png') and entry.is_file(follow_symlinks=False):
                    paths.append(Path(entry.path))
                else:
                    result['omitted'].append('invalid-shot-entry')
    elif shots.exists() or shots.is_symlink():
        result['omitted'].append('invalid-shots-directory')
    remaining=limit
    for p in sorted(paths,key=lambda p:(p.parent!=attempt,p.name)):
        name=p.relative_to(attempt).as_posix()
        if p.parent.resolve()!=p.parent:
            result['omitted'].append(name)
            continue
        try:
            fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
            with os.fdopen(fd,'rb') as f:
                st=os.fstat(f.fileno())
                if not stat.S_ISREG(st.st_mode) or st.st_size>remaining:
                    result['omitted'].append(name)
                    continue
                data=f.read(remaining+1)
                if len(data)!=st.st_size or len(data)>remaining:
                    result['omitted'].append(name)
                    continue
        except OSError:
            result['omitted'].append(name)
            continue
        remaining-=len(data)
        result['files'].append(dict(path=name,bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),base64=base64.b64encode(data).decode('ascii')))
    result['status']='partial' if result['omitted'] else 'captured'
    return result
