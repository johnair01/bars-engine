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
    def quiescence_gate(name):
        # A service-stop barrier: the interrupted launcher cannot be alive, and no straggler
        # container or sibling broker may still touch the runtime for this dedicated identity.
        if not _re.fullmatch(r'bars-[a-f0-9]{32}',name): return False
        import os as _pid
        def others_running():
            out=_sp.run(['pgrep','-f','[b]ridge-src/broker_service.py'],capture_output=True,text=True).stdout.split()
            hits=[pid for pid in out if int(pid)!=_pid.getpid()]
            print('QUICKCHECK others=',hits, flush=True)
            return bool(hits)
        if others_running():
            print('QUICKCHECK others_running=True', flush=True); return False
        from recovery_quiescence import confirm_quiescence as sealed_quiescence
        return sealed_quiescence(name,stop_barrier=lambda: not others_running())
    while True:
        worked=run_once(transport,journal,root/"mirror.git",root/"staging",approved,
            confirm_quiescence=quiescence_gate if _os.environ.get('BOX_EXECUTION_RECONCILE')=='confirm' else None)
        if not worked:
            time.sleep(5)

if __name__=="__main__":
    main()
