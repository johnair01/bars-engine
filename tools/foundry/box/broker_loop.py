"""Single-job integration core. Service activation requires host and recovery proofs."""
import fcntl
import time
import uuid
from broker_transport import LeaseGuard
from dependency_snapshot import resolve_snapshot
from broker_workspace import prepare_workspace
from broker_receipt import bind_receipt
from broker_recovery import reconcile
from execution_contract import validate
from isolation_plan import container_argv
from execution_adapter import supervise
from podman_backend import PodmanBackend

IMAGE='docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'

def run_once(transport,journal,mirror,staging,approved_commits,confirm_quiescence=None, node_image=None, node_commits=frozenset(), dependency_root=None):
    with (journal.root/'broker.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        for job_id,record in journal.unresolved():
            if record.get('state')!='receipt':
                if confirm_quiescence is None:
                    raise RuntimeError('unresolved execution; reconciliation required')
                receipt=reconcile(record,confirm_quiescence=confirm_quiescence,image=record.get('image',IMAGE))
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
        request=validate(basis['request'])
        image=IMAGE if request['argv'][0]=='python3' else node_image
        record.update(commit=request['commit'],fingerprint=basis['fingerprint'],image=image)
        journal.save(claim['id'],record)
        if request['argv'][0]!='python3' and (not node_image or request['commit'] not in node_commits): raise ValueError('runtime not approved')
        with LeaseGuard(transport,claim) as lease:
            with prepare_workspace(mirror,staging,request['commit'],(approved_commits if request['argv'][0]=='python3' else node_commits)) as workspace:
                if lease.lost.is_set(): raise RuntimeError('lease lost before launch')
                dependencies=None
                if request['argv'][0]=='node':
                    if dependency_root is None: raise ValueError('dependency snapshot root required')
                    dependencies=resolve_snapshot(dependency_root,workspace,request['commit'],image)
                    (workspace/'node_modules').mkdir(exist_ok=False)
                argv=container_argv(request,image=image,workspace=str(workspace),job_id=name,dependencies=dependencies)
                record.update(state='launching',workspace=str(workspace))
                journal.save(claim['id'],record)
                backend=PodmanBackend(argv,'bars-'+name)
                def persist(outcome):
                    record.update(state='stopping',outcome=outcome)
                    journal.save(claim['id'],record)
                receipt=supervise(backend,timeout=request['timeout'],clock=time.monotonic,
                    cancelled=lease.lost.is_set,persist=persist)
                receipt=bind_receipt(receipt,job_id=claim['id'],claimant=claim['claimant'],
                    attempt=claim['attempt'],commit=request['commit'],fingerprint=basis['fingerprint'],image=image)
                record.update(state='receipt',receipt=receipt)
                journal.save(claim['id'],record)
            if lease.lost.is_set(): raise RuntimeError('lease lost; receipt retained')
            if not transport.complete(claim,receipt): raise RuntimeError('completion not acknowledged')
            journal.acknowledge(claim['id'])
        return True
