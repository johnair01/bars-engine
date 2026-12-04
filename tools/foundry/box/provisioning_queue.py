"""Local unprivileged queue. Transport must authenticate requester before calling."""
import sqlite3
import json
import uuid
from provisioning_contract import validate,fingerprint

class Queue:
    def __init__(self,path):
        self.db=sqlite3.connect(path,timeout=10,isolation_level=None)
        self.db.execute("CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, requester TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, request TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT, UNIQUE(requester,key))")
    def submit(self,requester,raw):
        if not isinstance(requester,str) or not requester: raise ValueError('requester required')
        request=validate(raw)
        digest=fingerprint(request)
        self.db.execute("INSERT INTO jobs VALUES(?,?,?,?,?,'ready',NULL) ON CONFLICT(requester,key) DO NOTHING",(str(uuid.uuid4()),requester,request['idempotencyKey'],digest,json.dumps(request)))
        job,stored,state=self.db.execute("SELECT id,fingerprint,state FROM jobs WHERE requester=? AND key=?",(requester,request['idempotencyKey'])).fetchone()
        if stored!=digest: raise ValueError('idempotency conflict')
        return dict(id=job,state=state)
    def claim(self):
        row=self.db.execute("UPDATE jobs SET state='claimed' WHERE id=(SELECT id FROM jobs WHERE state='ready' ORDER BY rowid LIMIT 1) RETURNING id,request").fetchone()
        return None if row is None else dict(id=row[0],request=json.loads(row[1]))
    def status(self,requester,job):
        row=self.db.execute("SELECT state,receipt FROM jobs WHERE requester=? AND id=?",(requester,job)).fetchone()
        if row is None: raise ValueError('job not found')
        return dict(state=row[0],receipt=json.loads(row[1]) if row[1] else None)
    def complete(self,job,receipt,success):
        encoded=json.dumps(receipt,allow_nan=False)
        if len(encoded.encode())>1048576: raise ValueError('receipt too large')
        return self.db.execute("UPDATE jobs SET state=?,receipt=? WHERE id=? AND state='claimed'",('done' if success else 'failed',encoded,job)).rowcount==1
    def quarantine(self):
        return self.db.execute("UPDATE jobs SET state='held' WHERE state='claimed'").rowcount
