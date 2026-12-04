"""Persistent polling entrypoint; fail closed on unresolved nonreceipt recovery."""
import os
import time
from pathlib import Path
from broker_journal import Journal
from broker_transport import Transport
from broker_loop import run_once
from broker_startup import startup_cleanup

def main():
    if os.geteuid()==0:
        raise RuntimeError("broker must be unprivileged")
    root=Path(os.environ["BOX_EXECUTION_STATE"]).resolve(strict=True)
    config=Path(os.environ["BOX_EXECUTION_APPROVALS"])
    approved=frozenset(config.read_text().split())
    if not approved or any(len(x)!=40 or any(c not in "0123456789abcdef" for c in x) for x in approved):
        raise ValueError("invalid approved commit list")
    token=(Path(os.environ["CREDENTIALS_DIRECTORY"])/"broker-token").read_text().strip()
    transport=Transport(token)
    journal=Journal(root/"journal")
    startup_cleanup(journal)
    import os as _os
    import subprocess as _sp
    import re as _re
    pidfile=root/"broker.pid"
    def register_self():
        pidfile.write_text(str(_os.getpid()))
    def others_running():
        # The launcher identity is one pidfile: a live pid that is not this process is another broker.
        try: other=int(pidfile.read_text().strip())
        except Exception: return False
        return other!=_os.getpid() and _pid.path.exists(f'/proc/{other}')
    def quiescence_gate(name):
        if not _re.fullmatch(r'bars-[a-f0-9]{32}',name): return False
        if others_running(): return False
        from recovery_quiescence import confirm_quiescence as sealed_quiescence
        return sealed_quiescence(name,stop_barrier=lambda: not others_running())
    register_self()
    while True:
        worked=run_once(transport,journal,root/"mirror.git",root/"staging",approved,
            confirm_quiescence=quiescence_gate if _os.environ.get('BOX_EXECUTION_RECONCILE')=='confirm' else None)
        if not worked:
            time.sleep(5)

if __name__=="__main__":
    main()
