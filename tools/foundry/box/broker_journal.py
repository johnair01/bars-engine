"""Single-writer broker journal. Unresolved entries must block automatic replay."""
import json
import os
import re
import tempfile
from pathlib import Path

class Journal:
    def __init__(self,root):
        self.root=Path(root).resolve(strict=True)
        if not self.root.is_dir() or self.root.stat().st_uid!=os.getuid() or self.root.stat().st_mode & 0o077:
            raise ValueError('private journal directory required')
    def path(self,job_id):
        if not isinstance(job_id,str) or not re.fullmatch('[a-zA-Z0-9-]{1,128}',job_id):
            raise ValueError('invalid job identity')
        return self.root/(job_id+'.json')
    def save(self,job_id,record):
        target=self.path(job_id)
        data=json.dumps(record,sort_keys=True,allow_nan=False).encode()
        if len(data)>1048576: raise ValueError('journal record too large')
        fd,name=tempfile.mkstemp(dir=self.root,prefix='.pending-')
        try:
            with os.fdopen(fd,'wb') as out:
                out.write(data)
                out.flush()
                os.fsync(out.fileno())
            os.replace(name,target)
            self.sync()
        finally:
            if os.path.exists(name): os.unlink(name)
    def sync(self):
        fd=os.open(self.root,os.O_RDONLY|os.O_DIRECTORY)
        try: os.fsync(fd)
        finally: os.close(fd)
    def unresolved(self):
        return [(p.stem,json.loads(p.read_text())) for p in sorted(self.root.glob('*.json'))]
    def acknowledge(self,job_id):
        self.path(job_id).unlink()
        self.sync()
