"""Worker core. Installed recipe is trusted independently of candidate revision."""
import os
import fcntl
import selectors
import time
from execution_evidence import StreamEvidence, seal_receipt
import subprocess
import signal
from pathlib import Path
from provisioning_contract import validate,fingerprint
from provisioning_queue import Queue

def run_once(queue,recipe,image,timeout=900):
    if os.geteuid()==0: raise RuntimeError('worker must be unprivileged')
    job=queue.claim()
    if job is None: return False
    request=validate(job['request'])
    receipt=dict(jobId=job['id'],revision=request['revision'],fingerprint=fingerprint(request))
    evidence=StreamEvidence()
    proc=subprocess.Popen(['/bin/bash',str(recipe),request['revision'],image],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,start_new_session=True,env={'HOME':os.environ['HOME'],'PATH':'/usr/bin:/bin','USER':os.environ['USER'],'XDG_RUNTIME_DIR':os.environ.get('XDG_RUNTIME_DIR','')})
    deadline=time.monotonic()+timeout
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout,selectors.EVENT_READ)
            while selector.get_map():
                remaining=deadline-time.monotonic()
                if remaining<=0: raise TimeoutError('qualification deadline exceeded')
                for key,_ in selector.select(min(remaining,0.2)):
                    chunk=os.read(key.fd,65536)
                    if chunk: evidence.feed(chunk)
                    else: selector.unregister(key.fileobj)
                    if evidence.total>16*1024*1024: raise RuntimeError('qualification output budget exceeded')
        code=proc.wait(timeout=max(0,deadline-time.monotonic()))
    except BaseException:
        try: os.killpg(proc.pid,signal.SIGKILL)
        except ProcessLookupError: pass
        proc.wait(timeout=10)
        # No terminal receipt until independently confirmed container cleanup.
        raise
    finally:
        proc.stdout.close()
    receipt.update(exitCode=code,logs=evidence.snapshot(),published=False,activated=False)
    if not queue.complete(job['id'],seal_receipt(receipt),code==0): raise RuntimeError('completion rejected')
    return True

def main():
    root=Path(os.environ['FOUNDRY_PROVISION_STATE']).resolve(strict=True)
    recipe=Path(__file__).resolve().parent/'provision-node-snapshot.sh'
    image=os.environ['FOUNDRY_NODE_IMAGE']
    with (root/'worker.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        q=Queue(root/'queue.db')
        if q.quarantine() or q.db.execute("SELECT 1 FROM jobs WHERE state='held' LIMIT 1").fetchone():
            raise RuntimeError('unresolved provisioning job; reconciliation required')
        import time
        while True:
            if not run_once(q,recipe,image): time.sleep(5)

if __name__=='__main__': main()
