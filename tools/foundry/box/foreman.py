"""Pure decision instrument. Never grants execution authority or performs I/O."""
from dataclasses import dataclass
import re

@dataclass(frozen=True)
class Decision:
    action: str
    reason: str


def next_action(*, revision, approved_commits, dependencies_ready, candidate_ready,
                job_state='none', receipt_verified=False, published=False,
                attempts=0, max_attempts=3):
    if not isinstance(revision, str) or not re.fullmatch(r'[a-f0-9]{40}', revision):
        raise ValueError('exact revision required')
    if type(attempts) is not int or type(max_attempts) is not int or not 0 <= attempts <= max_attempts <= 10 or max_attempts < 1:
        raise ValueError('invalid retry budget')
    if job_state not in {'none','queued','running','succeeded','failed','quarantined'}:
        raise ValueError('unknown job state')
    if any(type(v) is not bool for v in (dependencies_ready,candidate_ready,receipt_verified,published)):
        raise ValueError('boolean evidence required')
    if published and not (receipt_verified and job_state == 'succeeded'):
        raise ValueError('publication without verified success')
    if job_state == 'quarantined':
        return Decision('reconcile','quarantined execution must not be retried')
    if job_state in {'queued','running'}:
        return Decision('observe','existing job owns execution')
    if job_state == 'succeeded':
        if not receipt_verified:
            return Decision('verify_receipt','terminal status alone is insufficient')
        return Decision('complete' if published else 'publish', 'verified success')
    if job_state == 'failed':
        if not receipt_verified:
            return Decision('verify_receipt','failure evidence required before repair')
        return Decision('repair' if attempts < max_attempts else 'escalate','bounded retry budget')
    if not candidate_ready:
        return Decision('prepare_candidate','candidate missing')
    if not dependencies_ready:
        return Decision('resolve_dependencies','approved dependency closure missing')
    if revision not in approved_commits:
        return Decision('request_review','exact revision not authorized')
    if attempts >= max_attempts:
        return Decision('escalate','retry budget exhausted')
    return Decision('submit','eligible for existing broker validation')
