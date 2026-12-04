import os, time, tempfile, uuid, json, hashlib
from pathlib import Path
from isolation_plan import container_argv
from podman_backend import PodmanBackend
from execution_adapter import supervise

IMAGE='docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'
assert os.geteuid()!=0
with tempfile.TemporaryDirectory() as directory:
    workspace=Path(directory)
    (workspace/'fixture').write_text('readable')
    def proof(label, code, expected, timeout=15, cancel_after=None):
        job=uuid.uuid4().hex
        request=dict(repository='johnair01/bars-engine',commit='30830616c88c831fa2f4cfd811ad241382bb6ef7',profile='development',argv=['python3','-c',code],cwd='.',timeout=timeout,idempotencyKey=job)
        argv=container_argv(request,image=IMAGE,workspace=str(workspace),job_id=job)
        backend=PodmanBackend(argv,'bars-'+job)
        start=time.monotonic()
        outcomes=[]
        receipt=supervise(backend,timeout=timeout,clock=time.monotonic,cancelled=lambda: cancel_after is not None and time.monotonic()-start>=cancel_after,persist=outcomes.append)
        assert receipt['outcome']==expected, receipt
        assert receipt['cleanupConfirmed'] is True
        assert outcomes==[expected]
        payload=dict(receipt)
        digest=payload.pop('receiptSha256')
        assert hashlib.sha256(json.dumps(payload,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()==digest
        for stream in receipt['streams'].values():
            if not stream['truncated']:
                assert hashlib.sha256(stream['text'].encode()).hexdigest()==stream['sha256']
        print(label, json.dumps(receipt),flush=True)
    proof('success','import sys; print("stdout"); print("stderr",file=sys.stderr)','succeeded')
    proof('nonzero','raise SystemExit(7)','failed')
    proof('timeout','import time; time.sleep(60)','timeout',timeout=3)
    proof('cancel','import time; time.sleep(60)','cancelled',cancel_after=2)
    proof('isolation',"""import os, pathlib, socket
assert os.getuid()==65532
assert pathlib.Path('/workspace/fixture').read_text()=='readable'
try:
    pathlib.Path('/workspace/write').write_text('bad')
except OSError: pass
else: raise AssertionError('workspace writable')
try:
    os.stat('/root/.ssh')
except (PermissionError, FileNotFoundError): pass
else: raise AssertionError('root SSH path accessible')
assert 'COUNCIL_MENU_TOKEN' not in os.environ
assert 'DATABASE_URL' not in os.environ
assert not pathlib.Path('/var/run/docker.sock').exists()
assert set(os.listdir('/sys/class/net'))=={'lo'}
assert pathlib.Path('/sys/fs/cgroup/memory.max').read_text().strip()=='536870912'
assert pathlib.Path('/sys/fs/cgroup/pids.max').read_text().strip()=='64'
print('isolation checks passed')
""",'succeeded')
print('PROCESS_PROOF_PASS')
