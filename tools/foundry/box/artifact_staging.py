"""Candidate local artifact registration and staging; no broker integration.

The policy object and registry are supplied by trusted host code, never a job.
Process-local registry and locking do not provide durable production authority.
"""
import os
import json
import fcntl
import sqlite3
from contextlib import contextmanager
import re
import shutil
import tempfile
import threading
from pathlib import Path
from typing import Annotated, Literal
from pydantic import Field, StringConstraints
from ontology_kernel import Contract, Digest, Commit

Name = Annotated[str, StringConstraints(pattern=r'^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$')]
Identity = Annotated[str, StringConstraints(min_length=1, max_length=256)]

class Registration(Contract):
    registration_id: Name
    sha256: Digest
    bytes: Annotated[int, Field(ge=0)]
    media_type: Identity
    source_id: Identity
    owner: Identity
    provenance: Identity
    policy_reference: Identity

class StageInput(Contract):
    registration_id: Name
    destination: Name

class StageRequest(Contract):
    requester: Identity
    job_id: Name
    revision: Commit
    fence: Annotated[int, Field(ge=1)]
    inputs: Annotated[tuple[StageInput, ...], Field(min_length=1, max_length=128)]

class Registry:
    """Persistent registry under a private, trusted directory."""
    def __init__(self, directory):
        root = Path(directory)
        st = root.lstat()
        if not root.is_absolute() or root.is_symlink() or not root.is_dir() or root.resolve() != root or st.st_uid != os.getuid() or st.st_mode & 0o077:
            raise ValueError('private canonical registry root required')
        self.path = root / 'registrations.sqlite3'
        if self.path.is_symlink():
            raise ValueError('registry symlink forbidden')
        with sqlite3.connect(self.path) as db:
            db.execute('CREATE TABLE IF NOT EXISTS registrations (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
        os.chmod(self.path, 0o600)
    def register(self, registration):
        if not isinstance(registration, Registration):
            raise TypeError('registration required')
        try:
            with sqlite3.connect(self.path, timeout=10) as db:
                db.execute('INSERT INTO registrations (id, body) VALUES (?, ?)',
                           (registration.registration_id, registration.model_dump_json()))
        except sqlite3.IntegrityError as exc:
            raise ValueError('registration already exists') from exc
    def get(self, registration_id):
        with sqlite3.connect(self.path, timeout=10) as db:
            row = db.execute('SELECT body FROM registrations WHERE id = ?', (registration_id,)).fetchone()
        if row is None:
            raise KeyError(registration_id)
        return Registration.model_validate_json(row[0])

class Stager:
    def __init__(self, root, blob_store, registry, policy, max_bytes):
        self.root = Path(root)
        st = self.root.lstat()
        if not self.root.is_absolute() or self.root.is_symlink() or not self.root.is_dir() or self.root.resolve() != self.root or st.st_uid != os.getuid() or st.st_mode & 0o077:
            raise ValueError('private canonical staging root required')
        if type(max_bytes) is not int or max_bytes < 0:
            raise ValueError('invalid quota')
        self.blobs, self.registry, self.policy, self.max_bytes = blob_store, registry, policy, max_bytes
        self._identity = (st.st_dev, st.st_ino)
        self._lock = threading.Lock()

    @contextmanager
    def _process_lock(self):
        # Lock the directory inode itself, so independent Stager instances serialize.
        fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            st = os.fstat(fd)
            if st.st_uid != os.getuid() or st.st_mode & 0o077 or (st.st_dev, st.st_ino) != self._identity:
                raise ValueError('staging root identity changed')
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            os.close(fd)

    def stage(self, request):
        if not isinstance(request, StageRequest):
            raise TypeError('validated stage request required')
        names = [item.destination for item in request.inputs]
        if len(set(names)) != len(names):
            raise ValueError('duplicate destination')
        # Trusted policy checks requester, job, exact revision, fencing and current grant.
        with self._lock, self._process_lock():
            target = self.root / request.job_id
            self.policy.validate_claim(request)
            resolved, total = [], 0
            for item in request.inputs:
                reg = self.registry.get(item.registration_id)
                decision = self.policy.authorize(request, reg)
                if not isinstance(decision, str) or not decision:
                    raise PermissionError('policy did not authorize registration')
                data = self.blobs.read_verified(reg.sha256)
                if len(data) != reg.bytes:
                    raise ValueError('registered size mismatch')
                total += len(data)
                if total > self.max_bytes:
                    raise ValueError('staging quota exceeded')
                resolved.append((item, reg, decision, data))
            receipt = {'version':1, 'job_id':request.job_id, 'revision':request.revision, 'fence':request.fence,
                       'inputs':[{'registration_id':reg.registration_id, 'destination':item.destination, 'sha256':reg.sha256, 'bytes':reg.bytes, 'policy_decision':decision} for item, reg, decision, data in resolved]}
            receipt_bytes = (json.dumps(receipt, sort_keys=True, separators=(',', ':')) + '\n').encode()
            if target.exists() or target.is_symlink():
                if target.is_symlink() or not target.is_dir():
                    raise ValueError('invalid existing staging target')
                if set(os.listdir(target)) != set(names) | {'.stage-receipt.json'}:
                    raise ValueError('existing staging contents changed')
                def read_regular(name, maximum):
                    fd = os.open(target/name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                    with os.fdopen(fd, 'rb') as f:
                        import stat
                        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                            raise ValueError('invalid staged file')
                        return f.read(maximum + 1)
                if read_regular('.stage-receipt.json', len(receipt_bytes)) != receipt_bytes:
                    raise ValueError('replay differs from staged receipt')
                for item, reg, decision, data in resolved:
                    if read_regular(item.destination, len(data)) != data:
                        raise ValueError('staged input changed')
                self.policy.validate_claim(request)
                for item, reg, decision, data in resolved:
                    if self.policy.authorize(request, reg) != decision:
                        raise PermissionError('policy decision changed')
                return receipt
            tmp = Path(tempfile.mkdtemp(prefix='.stage-', dir=self.root))
            try:
                for item, reg, decision, data in resolved:
                    fd = os.open(tmp/item.destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o400)
                    with os.fdopen(fd, 'wb') as f:
                        f.write(data); f.flush(); os.fsync(f.fileno())
                self.policy.validate_claim(request)
                # Recheck grants immediately before publication; launch must revalidate too.
                for item, reg, decision, data in resolved:
                    if self.policy.authorize(request, reg) != decision:
                        raise PermissionError('policy decision changed')
                fd = os.open(tmp/'.stage-receipt.json', os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o400)
                with os.fdopen(fd, 'wb') as f:
                    f.write(receipt_bytes); f.flush(); os.fsync(f.fileno())
                os.chmod(tmp, 0o500)
                os.rename(tmp, target)
            except BaseException:
                if tmp.exists():
                    os.chmod(tmp, 0o700)
                    shutil.rmtree(tmp)
                raise
            return receipt
