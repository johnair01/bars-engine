"""Durable submit intent; caller supplies authenticated, idempotent gateway client.
No credentials, grants, or execution authority are managed here.
"""
import fcntl
import json
import re
from broker_journal import Journal
from execution_contract import validate, fingerprint

class Undertakings:
    def __init__(self, root):
        self.journal = Journal(root)

    def submit(self, undertaking_id, request, gateway):
        request = validate(request)
        path = self.journal.path(undertaking_id)
        with (self.journal.root / 'foreman.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if path.exists():
                record = json.loads(path.read_text())
                if record.get('fingerprint') != fingerprint(request) or record.get('request') != request:
                    raise ValueError('undertaking request changed')
                if record.get('state') == 'submitted':
                    return record['jobId']
                if record.get('state') != 'intent':
                    raise ValueError('unknown undertaking state')
            else:
                record = dict(version=1, state='intent', request=request, fingerprint=fingerprint(request))
                self.journal.save(undertaking_id, record)
            # If interrupted after remote submission, replay the exact same request/key.
            # The authenticated gateway must enforce idempotency.
            response = gateway.submit(request.copy())
            job = response.get('jobId') if isinstance(response, dict) else None
            if not isinstance(job, str) or not re.fullmatch(r'[a-zA-Z0-9-]{1,128}', job):
                raise ValueError('missing valid gateway job ID')
            record.update(state='submitted', jobId=job)
            self.journal.save(undertaking_id, record)
            return job
