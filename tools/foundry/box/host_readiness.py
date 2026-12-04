"""Read-only host observations; run outside the job sandbox under reviewed host identity."""
import json
import re
import subprocess
from pathlib import Path

APPROVALS = Path('/etc/bars-execution/approved-commits')
MIRROR = Path('/home/bars-exec/gateway/mirror.git')
ENV = {'PATH':'/usr/bin:/bin','LANG':'C','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_OPTIONAL_LOCKS':'0'}


def observe(revision, approvals=APPROVALS, mirror=MIRROR, run=subprocess.run):
    if not isinstance(revision,str) or not re.fullmatch(r'[a-f0-9]{40}',revision):
        raise ValueError('exact revision required')
    def probe(argv):
        try:
            return run(argv, env=ENV, capture_output=True, text=True, timeout=5, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return None
    def service(unit):
        result=probe(['/usr/bin/systemctl','is-active',unit])
        if result is None: return 'unknown'
        value=result.stdout.strip()
        return value if value in ('active','inactive','failed','activating','deactivating') else 'unknown'
    allowed='unknown'
    try:
        with approvals.open('rb') as handle: raw=handle.read(65537)
        tokens=raw.decode('ascii').split()
        if len(raw)<=65536 and tokens and all(re.fullmatch(r'[a-f0-9]{40}',v) for v in tokens):
            allowed='present' if revision in tokens else 'absent'
    except (OSError, UnicodeError): pass
    found='unknown'
    result=probe(['/usr/bin/git','--git-dir='+str(mirror),'cat-file','-t',revision])
    if result is not None and result.returncode==0:
        found='present' if result.stdout.strip()=='commit' else 'not-commit'
    return {'revision':revision,'broker_allowlist':allowed,'trusted_mirror':found,
            'broker_service':service('bars-execution-broker.service'),
            'worker_timer':service('box-calrunian-worker.timer'),
            'authority_changed':False}

if __name__=='__main__':
    import sys
    if len(sys.argv)!=2: raise SystemExit('exact revision required')
    print(json.dumps(observe(sys.argv[1]),sort_keys=True))
