"""Worker core. Installed recipe is trusted independently of candidate revision."""
import os
import fcntl
import hashlib
import subprocess
import tempfile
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
    with tempfile.TemporaryFile() as log:
        proc=subprocess.Popen(['/bin/bash',str(recipe),request['revision'],image],stdout=log,stderr=subprocess.STDOUT,start_new_session=True,env={'HOME':os.environ['HOME'],'PATH':'/usr/bin:/bin','USER':os.environ['USER'],'XDG_RUNTIME_DIR':os.environ.get('XDG_RUNTIME_DIR','')})
        try:
            code=proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid,signal.SIGKILL)
            proc.wait()
            # Podman descendants may survive; leave claim unresolved for inspection.
            raise RuntimeError('qualification timed out; reconciliation required')
        log.seek(0)
        digest=hashlib.sha256()
        prefix=bytearray()
        size=0
        while chunk:=log.read(65536):
            digest.update(chunk); size+=len(chunk)
            prefix.extend(chunk[:max(0,65536-len(prefix))])
        receipt.update(exitCode=code,logSha256=digest.hexdigest(),logBytes=size,logPrefix=prefix.decode(errors='replace'),truncated=size>len(prefix),published=False,activated=False)
        if not queue.complete(job['id'],receipt,code==0): raise RuntimeError('completion rejected')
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
