"""Materialize approved Git trees without executing checkout filters or hooks."""
import hashlib
import os
import re
import subprocess
import tempfile
from pathlib import Path
from contextlib import contextmanager

MAX_FILES=20000
MAX_BYTES=1024*1024*1024
MAX_BLOB=128*1024*1024
EXCLUDED_GITLINKS={'tools/spec-kit'}

def git(mirror,*args):
    return subprocess.check_output(['/usr/bin/git','--git-dir='+str(mirror),'-c','core.hooksPath=/dev/null',*args],
        env={'PATH':'/usr/bin:/bin','HOME':'/nonexistent','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_NO_REPLACE_OBJECTS':'1','GIT_TERMINAL_PROMPT':'0'},timeout=60)

@contextmanager
def prepare_workspace(mirror,staging,commit,approved_commits):
    if not isinstance(commit,str) or not re.fullmatch('[a-f0-9]{40}',commit) or commit not in approved_commits:
        raise ValueError('commit not approved')
    mirror=Path(mirror).resolve(strict=True)
    staging=Path(staging).resolve(strict=True)
    if git(mirror,'rev-parse','--verify',commit+'^{commit}').decode().strip()!=commit:
        raise ValueError('commit mismatch')
    entries=git(mirror,'ls-tree','-rlz',commit).split(b'\0')
    if len(entries)-1>MAX_FILES:
        raise ValueError('file count limit')
    total=0
    with tempfile.TemporaryDirectory(prefix='job-',dir=staging) as directory:
        workspace=Path(directory)
        for entry in entries:
            if not entry: continue
            meta,name=entry.split(b'\t',1)
            mode,kind,oid,size=meta.split()
            name=name.decode('utf-8','strict')
            parts=name.split('/')
            if any(p in ('','.','..','.git') for p in parts):
                raise ValueError('unsafe tree path')
            if mode==b'160000' and kind==b'commit' and name in EXCLUDED_GITLINKS:
                continue
            if mode not in (b'100644',b'100755') or kind!=b'blob':
                raise ValueError('unsupported tree entry: '+name)
            n=int(size)
            total+=n
            if n<0 or n>MAX_BLOB or total>MAX_BYTES:
                raise ValueError('workspace size limit')
            data=git(mirror,'cat-file','blob',oid.decode())
            if len(data)!=n or hashlib.sha1(b'blob '+str(n).encode()+b'\0'+data).hexdigest().encode()!=oid:
                raise ValueError('blob integrity mismatch')
            target=workspace.joinpath(*parts)
            target.parent.mkdir(parents=True,exist_ok=True)
            with target.open('xb') as out:
                out.write(data)
            target.chmod(0o755 if mode==b'100755' else 0o644)
            if hashlib.sha256(target.read_bytes()).digest()!=hashlib.sha256(data).digest():
                raise ValueError('workspace readback mismatch')
        yield workspace
