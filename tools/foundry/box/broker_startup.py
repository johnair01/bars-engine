"""Startup cleanup, run before polling, under the dedicated service identity."""
import fcntl
import os
import re
import subprocess

def startup_cleanup(journal, run=subprocess.run):
    if os.geteuid()==0:
        raise RuntimeError("unprivileged runtime required")
    env={k:os.environ[k] for k in ("HOME","USER","LOGNAME","XDG_RUNTIME_DIR","DBUS_SESSION_BUS_ADDRESS") if k in os.environ}
    env["PATH"]="/usr/bin:/bin"
    def call(*args):
        return run(["/usr/bin/podman",*args],env=env,check=True,
                   stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=45).stdout
    with (journal.root/"broker.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        records=journal.unresolved()
        known=set()
        for job_id,record in records:
            name=record["container"]
            if not re.fullmatch(r"bars-[a-f0-9]{32}",name) or record["claim"]["id"]!=job_id:
                raise RuntimeError("invalid journal identity")
            known.add(name)
        names=set(call("ps","--all","--format","{{.Names}}").decode().split())
        if names-known:
            raise RuntimeError("unknown containers; quarantine required")
        for name in sorted(names):
            call("rm","--force","--ignore",name)
        if call("ps","--all","--quiet").strip():
            raise RuntimeError("runtime not empty after cleanup")
        # Container absence alone does not establish launcher quiescence.
        # Nonreceipt journals remain held until a verified lifecycle barrier exists.
        return known
