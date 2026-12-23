"""Host recovery gate. Requires a separately verified service stop barrier."""
import os
import re
import subprocess

def confirm_quiescence(name, *, stop_barrier, run=subprocess.run):
    if not re.fullmatch(r'bars-[a-f0-9]{32}',name):
        return False
    if os.geteuid()==0 or stop_barrier() is not True:
        return False
    env={k:os.environ[k] for k in ('HOME','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS','USER','LOGNAME') if k in os.environ}
    env['PATH']='/usr/bin:/bin'
    def call(*args):
        return run(['/usr/bin/podman',*args],env=env,stdin=subprocess.DEVNULL,
                   stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
    try:
        if call('rm','--force','--ignore',name).returncode!=0:
            return False
        if call('container','exists',name).returncode!=1:
            return False
        # Dedicated account: no unrelated containers are permitted.
        listing=call('ps','--all','--quiet')
        return listing.returncode==0 and not listing.stdout.strip() and stop_barrier() is True
    except (OSError,subprocess.TimeoutExpired):
        return False
