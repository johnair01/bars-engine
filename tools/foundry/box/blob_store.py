"""Private bounded blob store; not an authorization or retrieval API."""
import hashlib
import os
import re
import stat
import tempfile
from pathlib import Path

class BlobStore:
    def __init__(self, root, max_bytes=1048576):
        self.root = Path(root)
        if type(max_bytes) is not int or max_bytes < 1:
            raise ValueError("invalid limit")
        self.max_bytes = max_bytes
        # Trusted operator supplies an existing private directory.
        s = self.root.lstat()
        if not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
            raise ValueError("store must be private and owned by collector")

    def read_verified(self, digest):
        if not isinstance(digest,str) or not re.fullmatch("[a-f0-9]{64}",digest):
            raise ValueError("invalid digest")
        fd = os.open(self.root / digest, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as f:
            s = os.fstat(f.fileno())
            if not stat.S_ISREG(s.st_mode) or s.st_size > self.max_bytes:
                raise ValueError("invalid blob")
            data = f.read(self.max_bytes+1)
        if len(data)>self.max_bytes or hashlib.sha256(data).hexdigest()!=digest:
            raise ValueError("blob integrity failure")
        return data

    def put(self, data):
        if type(data) is not bytes or len(data)>self.max_bytes:
            raise ValueError("invalid blob bytes")
        digest = hashlib.sha256(data).hexdigest()
        fd, name = tempfile.mkstemp(prefix=".pending-",dir=self.root)
        try:
            with os.fdopen(fd,"wb") as f:
                f.write(data)
                f.flush()
                os.fchmod(f.fileno(),0o400)
                os.fsync(f.fileno())
            try:
                os.link(name,self.root / digest,follow_symlinks=False)
            except FileExistsError:
                pass
            if self.read_verified(digest)!=data:
                raise ValueError("blob mismatch")
            dfd=os.open(self.root,os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                os.fsync(dfd)
            finally:
                os.close(dfd)
        finally:
            os.unlink(name)
        return {"sha256":digest,"bytes":len(data)}
