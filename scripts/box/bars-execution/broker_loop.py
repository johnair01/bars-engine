"""Single-job integration core. Service activation requires host and recovery proofs."""
import fcntl
import hashlib
import time
import uuid
from broker_transport import LeaseGuard
from broker_workspace import prepare_workspace
from broker_receipt import bind_receipt
from execution_evidence import seal_receipt
from broker_recovery import reconcile
from execution_contract import validate
from isolation_plan import container_argv
from execution_adapter import supervise
from podman_backend import PodmanBackend

IMAGE='docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'

def stream(text):
    data=text.encode()
    return dict(text=text,bytes=len(data),capturedBytes=len(data),truncated=False,
                sha256=hashlib.sha256(data).hexdigest())

def empty():
    return stream('')

def run_once(transport,journal,mirror,staging,approved_commits,confirm_quiescence=None):
    with (journal.root/'broker.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        for job_id,record in journal.unresolved():
            if record.get('state')!='receipt':
                if confirm_quiescence is None:
                    raise RuntimeError('unresolved execution; reconciliation required')
                receipt=reconcile(record,confirm_quiescence=confirm_quiescence,image=IMAGE)
                record.update(state='receipt',receipt=receipt)
                journal.save(job_id,record)
            if record['claim']['id']!=job_id or record['receipt']['jobId']!=job_id:
                raise RuntimeError('journal identity mismatch')
            if not transport.complete(record['claim'],record['receipt']):
                raise RuntimeError('recovery not acknowledged')
            journal.acknowledge(job_id)
            return True
        job=transport.claim()
        if job is None: return False
        claim=dict(id=job['id'],claimant=job['claimedBy'],attempt=job['attempts'])
        name=uuid.uuid4().hex
        record=dict(claim=claim,container='bars-'+name,state='claimed')
        basis=job['basis']
        try:
            request=validate(basis['request'])
            record.update(commit=request['commit'],fingerprint=basis['fingerprint'])
            journal.save(claim['id'],record)
            if request['argv'][0]!='python3': raise ValueError('runtime not approved')
        except (ValueError,KeyError) as rejection:
            # A predictable refusal is a completed job with evidence, never a crash the journal
            # cannot resolve: the process tree never started, so cleanup is confirmed.
            reason=str(rejection)
            receipt=seal_receipt(dict(backend='podman',outcome='failed',exitCode=None,
                cleanupConfirmed=True,streams={'stdout':empty(),'stderr':stream(reason)}))
            receipt=bind_receipt(receipt,job_id=claim['id'],claimant=claim['claimant'],
                attempt=claim['attempt'],commit=basis['request']['commit'],fingerprint=basis['fingerprint'],image=IMAGE)
            record.update(state='receipt',receipt=receipt)
            journal.save(claim['id'],record)
            if not transport.complete(record['claim'],record['receipt']):
                raise RuntimeError('recovery not acknowledged')
            journal.acknowledge(claim['id'])
            return True
        with LeaseGuard(transport,claim) as lease:
            if lease.lost.is_set(): raise RuntimeError('lease lost before launch')
            # Workspace preparation is still pre-launch: an unapproved or unmaterizable commit is a
            # refusal with evidence, not a crash holding an unresolvable journal entry.
            try:
                with prepare_workspace(mirror,staging,request['commit'],approved_commits) as workspace:
                    argv=container_argv(request,image=IMAGE,workspace=str(workspace),job_id=name)
                    record.update(state='launching',workspace=str(workspace))
                    journal.save(claim['id'],record)
                    backend=PodmanBackend(argv,'bars-'+name)
                    def persist(outcome):
                        record.update(state='stopping',outcome=outcome)
                        journal.save(claim['id'],record)
                    def cancelled():
                        return lease.lost.is_set() or lease.cancel_requested
                    receipt=supervise(backend,timeout=request['timeout'],clock=time.monotonic,
                        cancelled=cancelled,persist=persist)
                    receipt=bind_receipt(receipt,job_id=claim['id'],claimant=claim['claimant'],
                        attempt=claim['attempt'],commit=request['commit'],fingerprint=basis['fingerprint'],image=IMAGE)
                    record.update(state='receipt',receipt=receipt)
                    journal.save(claim['id'],record)
            except (ValueError,OSError) as rejection:
                reason=str(rejection)
                receipt=seal_receipt(dict(backend='podman',outcome='failed',exitCode=None,
                    cleanupConfirmed=True,streams={'stdout':empty(),'stderr':stream(reason)}))
                receipt=bind_receipt(receipt,job_id=claim['id'],claimant=claim['claimant'],
                    attempt=claim['attempt'],commit=request['commit'],fingerprint=basis['fingerprint'],image=IMAGE)
                record.update(state='receipt',receipt=receipt)
                journal.save(claim['id'],record)
            if lease.lost.is_set(): raise RuntimeError('lease lost; receipt retained')
            if not transport.complete(claim,receipt): raise RuntimeError('completion not acknowledged')
            journal.acknowledge(claim['id'])
        return True
