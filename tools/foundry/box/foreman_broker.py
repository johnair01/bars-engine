"""Pure broker evidence adapter. Transport must authenticate status independently."""
from execution_contract import validate
import hashlib
import json
from execution_evidence import seal_receipt
from foreman import next_action
import re

def gateway_fingerprint(request):
    """Match execution-jobs.ts normalize + JSON.stringify, not journal hash."""
    request = validate(request)
    ordered = {k: request[k] for k in ('repository','commit','profile','argv','cwd','timeout','idempotencyKey')}
    return hashlib.sha256(json.dumps(ordered, separators=(',', ':'), ensure_ascii=False).encode('utf-8')).hexdigest()

def normalize_state(state):
    return {'ready':'queued','claimed':'running','done':'succeeded','held':'quarantined'}.get(state,state)

def verified_terminal(request, job_id, status, expected_image):
    request = validate(request)
    if not isinstance(status, dict) or status.get('jobId') != job_id:
        raise ValueError('job identity mismatch')
    receipt = status.get('receipt')
    if not isinstance(receipt, dict):
        raise ValueError('missing receipt')
    body = dict(receipt)
    digest = body.pop('receiptSha256', None)
    if seal_receipt(body)['receiptSha256'] != digest:
        raise ValueError('receipt digest mismatch')
    if (body.get('jobId') != job_id or body.get('commit') != request['commit']
        or body.get('requestFingerprint') != gateway_fingerprint(request)
        or body.get('image') != expected_image
        or not re.fullmatch(r'[a-z0-9./:_-]+@sha256:[a-f0-9]{64}', expected_image)
        or body.get('backend') != 'podman' or body.get('cleanupConfirmed') is not True
        or type(body.get('attempt')) is not int or body['attempt'] < 1
        or body['attempt'] != status.get('attempts') or not body.get('claimant')):
        raise ValueError('receipt binding mismatch')
    state = normalize_state(status.get('state'))
    if state not in ('succeeded','failed') or body.get('outcome') != state:
        raise ValueError('terminal outcome mismatch')
    code = body.get('exitCode')
    if type(code) is not int or (code == 0) != (state == 'succeeded'):
        raise ValueError('exit code mismatch')
    return digest

def decide(request, *, approved_commits, dependencies_ready, candidate_ready,
           job_id=None, status=None, expected_image=None, attempts=0, max_attempts=3):
    request = validate(request)
    if status is not None and (not job_id or status.get('jobId') != job_id):
        raise ValueError('status is not bound to undertaking')
    if job_id and status is None:
        return 'observe'
    state = 'none' if status is None else normalize_state(status.get('state'))
    verified = False
    if state in ('succeeded','failed'):
        verified_terminal(request,job_id,status,expected_image)
        verified = True
    return next_action(revision=request['commit'],approved_commits=approved_commits,
        dependencies_ready=dependencies_ready,candidate_ready=candidate_ready,
        job_state=state,receipt_verified=verified,attempts=attempts,
        max_attempts=max_attempts).action
