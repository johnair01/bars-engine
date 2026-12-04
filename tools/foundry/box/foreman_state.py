"""Durable submit intent; caller supplies authenticated, idempotent gateway client.
No credentials, grants, or execution authority are managed here.
"""
import fcntl
import json
import re
from broker_journal import Journal
from execution_contract import validate, fingerprint
from foreman_broker import verified_terminal, normalize_state
from copy import deepcopy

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
                if record.get('state') in ('submitted','verified','published'):
                    return record['jobId']
                if record.get('state') != 'intent':
                    raise ValueError('unknown undertaking state')
            else:
                record = dict(version=1, state='intent', request=request, fingerprint=fingerprint(request))
                self.journal.save(undertaking_id, record)
            # If interrupted after remote submission, replay the exact same request/key.
            # The authenticated gateway must enforce idempotency.
            response = gateway.submit(deepcopy(request))
            job = response.get('jobId') if isinstance(response, dict) else None
            if not isinstance(job, str) or not re.fullmatch(r'[a-zA-Z0-9-]{1,128}', job):
                raise ValueError('missing valid gateway job ID')
            record.update(state='submitted', jobId=job)
            self.journal.save(undertaking_id, record)
            return job

    def complete(self, undertaking_id, gateway, expected_image, accept, publisher):
        """Advance one undertaking using trusted host adapters.
        accept(request, receipt) must independently enforce semantic qualification.
        publisher.put(key, evidence) must be idempotent; publisher.read(key) must
        return the persisted evidence, not an echo of the submitted request.
        """
        path = self.journal.path(undertaking_id)
        with (self.journal.root / 'foreman.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            record = json.loads(path.read_text())
            request = validate(record['request'])
            if record['fingerprint'] != fingerprint(request):
                raise ValueError('journal request identity mismatch')
            state = record['state']
            if state == 'intent':
                return 'resume_submission'
            if state not in ('submitted','verified','published'):
                raise ValueError('unknown undertaking state')
            if state == 'submitted':
                status = gateway.status(record['jobId'])
                if status.get('jobId') != record['jobId']:
                    raise ValueError('status identity mismatch')
                remote = normalize_state(status.get('state'))
                if remote in ('queued','running'):
                    return 'observe'
                if remote == 'quarantined':
                    return 'reconcile'
                verified_terminal(request, record['jobId'], status, expected_image)
                if remote != 'succeeded':
                    return 'repair_review'
                if accept(deepcopy(request), deepcopy(status['receipt'])) is not True:
                    return 'qualification_failed'
                record.update(state='verified', status=status, expectedImage=expected_image)
                self.journal.save(undertaking_id, record)
            if record['expectedImage'] != expected_image:
                raise ValueError('runtime identity changed')
            digest = verified_terminal(request, record['jobId'], record['status'], expected_image)
            if normalize_state(record['status']['state']) != 'succeeded':
                raise ValueError('stored execution not successful')
            if accept(deepcopy(request), deepcopy(record['status']['receipt'])) is not True:
                return 'qualification_failed'
            key = 'foreman-' + digest
            evidence = dict(version=1, request=request, receipt=record['status']['receipt'])
            if record['state'] != 'published':
                publisher.put(key, deepcopy(evidence))
            if publisher.read(key) != evidence:
                return 'publication_unconfirmed'
            if record['state'] != 'published':
                record.update(state='published', publicationKey=key)
                self.journal.save(undertaking_id, record)
            elif record.get('publicationKey') != key:
                raise ValueError('publication identity mismatch')
            return 'complete'
