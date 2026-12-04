"""Private Linux blob store; trusted collector only."""
import hashlib
import os
import re
import stat
import fcntl
import secrets
from contextlib import contextmanager

DIGEST = re.compile(r"[a-f0-9]{64}")
PENDING = re.compile(r"\.pending-[a-f0-9]{32}")

class BlobStore:
    def __init__(self, root, max_bytes=1048576, total_bytes=67108864, max_objects=4096):
        if any(type(n) is not int or n < 1 for n in (max_bytes,total_bytes,max_objects)):
            raise ValueError("invalid limits")
        self.max_bytes, self.total_bytes, self.max_objects = max_bytes,total_bytes,max_objects
        self.fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            s = os.fstat(self.fd)
            if s.st_uid != os.getuid() or s.st_mode & 0o077:
                raise ValueError("store must be private and owned by collector")
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    @contextmanager
    def locked(self):
        # Separate open description for each writer, including threads.
        fd = os.open(".",os.O_RDONLY | os.O_DIRECTORY,dir_fd=self.fd)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX)
            yield
        finally:
            os.close(fd)

    def read_verified(self, digest):
        if not isinstance(digest,str) or not DIGEST.fullmatch(digest):
            raise ValueError("invalid digest")
        fd = os.open(digest,os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,dir_fd=self.fd)
        with os.fdopen(fd,"rb") as f:
            s = os.fstat(f.fileno())
            if not stat.S_ISREG(s.st_mode) or s.st_size > self.max_bytes:
                raise ValueError("invalid blob")
            data = f.read(self.max_bytes+1)
        if len(data)>self.max_bytes or hashlib.sha256(data).hexdigest()!=digest:
            raise ValueError("blob integrity failure")
        return data

    def inventory_locked(self):
        count = size = 0
        for name in os.listdir(self.fd):
            s = os.stat(name,dir_fd=self.fd,follow_symlinks=False)
            if not stat.S_ISREG(s.st_mode) or s.st_uid != os.getuid():
                raise ValueError("unexpected store entry")
            if PENDING.fullmatch(name):
                os.unlink(name,dir_fd=self.fd)
            elif DIGEST.fullmatch(name):
                count += 1
                size += s.st_size
            else:
                raise ValueError("unexpected store entry")
        os.fsync(self.fd)
        return count,size

    def put(self,data):
        if type(data) is not bytes or len(data)>self.max_bytes:
            raise ValueError("invalid blob bytes")
        digest = hashlib.sha256(data).hexdigest()
        with self.locked():
            count,size = self.inventory_locked()
            try:
                existing = self.read_verified(digest)
            except FileNotFoundError:
                existing = None
            if existing is not None:
                if existing != data:
                    raise ValueError("blob mismatch")
                return {"sha256":digest,"bytes":len(data)}
            if count >= self.max_objects or size+len(data)>self.total_bytes:
                raise ValueError("store quota exceeded")
            name = ".pending-"+secrets.token_hex(16)
            fd = os.open(name,os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,0o600,dir_fd=self.fd)
            try:
                with os.fdopen(fd,"wb") as f:
                    f.write(data)
                    f.flush()
                    os.fchmod(f.fileno(),0o400)
                    os.fsync(f.fileno())
                os.link(name,digest,src_dir_fd=self.fd,dst_dir_fd=self.fd,follow_symlinks=False)
                os.fsync(self.fd)
                if self.read_verified(digest)!=data:
                    raise ValueError("blob mismatch")
            finally:
                os.unlink(name,dir_fd=self.fd)
                os.fsync(self.fd)
        return {"sha256":digest,"bytes":len(data)}
