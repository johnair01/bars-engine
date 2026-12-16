"""Single-job integration core. Service activation requires host and recovery proofs."""
import fcntl
import time
import uuid
from broker_transport import LeaseGuard
from broker_workspace import prepare_workspace
from broker_receipt import bind_receipt
from broker_recovery import reconcile
from pathlib import Path
from execution_contract import validate
from registered_jobs import authorize, deps_dir, match
from isolation_plan import container_argv
from execution_adapter import supervise
from execution_evidence import browser_artifacts
from podman_backend import PodmanBackend
from host_inspect import execute_host_inspection

IMAGE='docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'

def run_once(transport,journal,mirror,staging,approved_commits,confirm_quiescence=None,node_image=None,deps_root=None,host_revision=None):
    with (journal.root/'broker.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        for job_id,record in journal.unresolved():
            if record.get('state')!='receipt':
                if record.get('profile')=='host-inspect':
                    raise RuntimeError('interrupted host inspection; manual reconciliation required')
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
        job=transport.claim(host_revision) if host_revision else transport.claim()
        if job is None: return False
        claim=dict(id=job['id'],claimant=job['claimedBy'],attempt=job['attempts'])
        name=uuid.uuid4().hex
        record=dict(claim=claim,container='bars-'+name,state='claimed')
        basis=job['basis']
        request=validate(basis['request'])
        if request['profile']=='host-inspect':
            if not host_revision or request['commit']!=host_revision or host_revision not in approved_commits:
                raise ValueError('host inspection not admitted')
            record.update(profile='host-inspect',commit=request['commit'],fingerprint=basis['fingerprint'])
            journal.save(claim['id'],record)
            with LeaseGuard(transport,claim) as lease:
                if lease.lost.is_set(): raise RuntimeError('lease lost before inspection')
                record.update(state='launching')
                journal.save(claim['id'],record)
                receipt=execute_host_inspection(request,claim,basis['fingerprint'],lease.lost.is_set)
                record.update(state='receipt',receipt=receipt)
                journal.save(claim['id'],record)
                if lease.lost.is_set(): raise RuntimeError('lease lost; receipt retained')
                if not transport.complete(claim,receipt): raise RuntimeError('completion not acknowledged')
                journal.acknowledge(claim['id'])
            return True
        node_job=match(request)
        image=node_image if node_job and node_image else IMAGE
        record.update(commit=request['commit'],fingerprint=basis['fingerprint'],image=image)
        runtime=authorize(request)
        if runtime!='python3' and not (node_image and deps_root): raise ValueError('node runtime not provisioned')
        journal.save(claim['id'],record)
        with LeaseGuard(transport,claim) as lease:
            with prepare_workspace(mirror,staging,request['commit'],approved_commits) as workspace:
                if lease.lost.is_set(): raise RuntimeError('lease lost before launch')
                deps=None
                if runtime!='python3':
                    (Path(workspace)/'node_modules').mkdir()
                    try: deps=deps_dir(deps_root,workspace)
                    except ValueError:
                        journal.acknowledge(claim['id'])  # nothing launched: do not strand the broker on a refusal
                        raise
                browser_options={}
                if node_job=='browser-verify-first-spark':
                    # Fresh verified tree: only named state directories become writable.
                    for part in ('.local-dev','.next'):
                        (Path(workspace)/part).mkdir(exist_ok=False)
                    browser_options['browser_commit']=request['commit']
                argv=container_argv(request,image=image,workspace=str(workspace),job_id=name,**({'deps':deps} if deps else {}),**browser_options)
                record.update(state='launching',workspace=str(workspace))
                journal.save(claim['id'],record)
                backend=PodmanBackend(argv,'bars-'+name)
                def persist(outcome):
                    record.update(state='stopping',outcome=outcome)
                    journal.save(claim['id'],record)
                receipt=supervise(backend,timeout=request['timeout'],clock=time.monotonic,
                    cancelled=lease.lost.is_set,persist=persist,
                    limit=16384 if node_job=='browser-verify-first-spark' else 65536,
                    stdout_tail_limit=8192 if node_job=='browser-verify-first-spark' else 0)
                artifacts=browser_artifacts(workspace) if node_job=='browser-verify-first-spark' else None
                receipt=bind_receipt(receipt,artifacts=artifacts,job_id=claim['id'],claimant=claim['claimant'],
                    attempt=claim['attempt'],commit=request['commit'],fingerprint=basis['fingerprint'],image=image)
                record.update(state='receipt',receipt=receipt)
                journal.save(claim['id'],record)
            if lease.lost.is_set(): raise RuntimeError('lease lost; receipt retained')
            if not transport.complete(claim,receipt): raise RuntimeError('completion not acknowledged')
            journal.acknowledge(claim['id'])
        return True
