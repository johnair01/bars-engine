"""Fixed host service switch for an independently approved lifecycle operation.
Requires an authorized administrator, not the ordinary execution broker.
Never changes credentials, grants, environment, or service unit definitions.
"""
import fcntl
import os
import re
import stat
import subprocess
import time
from pathlib import Path
from installer import authorized_lifecycle_request

UNIT = "bars-execution-broker.service"
LINK = Path("/opt/bars-execution")
JOURNAL = Path("/home/bars-exec/gateway/journal")
APPROVALS = Path("/etc/bars-execution/approved-commits")
ENV = {"PATH":"/usr/bin:/bin","LANG":"C","HOME":"/root"}

def systemctl(*args):
    return subprocess.run(["/usr/bin/systemctl",*args,UNIT],env=ENV,
        stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
        timeout=60,check=True,text=True).stdout.strip()

def trusted(path, directory=False):
    for parent in reversed(path.parents):
        s=parent.lstat()
        if not stat.S_ISDIR(s.st_mode) or s.st_uid!=0 or s.st_mode & 0o022:
            raise PermissionError("untrusted installation ancestor")
    s=path.lstat()
    if s.st_uid!=0 or s.st_mode & 0o022 or not (stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)):
        raise PermissionError("untrusted installed object")

def staged(revision):
    if not isinstance(revision,str) or not re.fullmatch("[a-f0-9]{40}",revision):
        raise ValueError("exact revision required")
    dest=LINK.parent/("bars-execution-"+revision)
    trusted(dest,True)
    for p in dest.iterdir():
        trusted(p)
    if not (dest/"broker_service.py").is_file():
        raise ValueError("missing staged broker")
    trusted(APPROVALS)
    if revision not in APPROVALS.read_text().split():
        raise PermissionError("revision not locally approved")
    return dest

def current():
    trusted(LINK.parent,True)
    if not LINK.is_symlink() or LINK.lstat().st_uid!=0:
        raise PermissionError("root-owned broker symlink required")
    dest=LINK.resolve(strict=True)
    if dest.parent!=LINK.parent or not re.fullmatch("bars-execution-[a-f0-9]{40}",dest.name):
        raise ValueError("unexpected active broker path")
    return staged(dest.name.removeprefix("bars-execution-"))

def replace_link(dest):
    tmp=LINK.with_name(".bars-execution-switch-"+str(os.getpid()))
    try:
        tmp.symlink_to(dest)
        os.replace(tmp,LINK)
        fd=os.open(LINK.parent,os.O_RDONLY|os.O_DIRECTORY)
        try: os.fsync(fd)
        finally: os.close(fd)
    finally:
        if tmp.is_symlink(): tmp.unlink()

def active():
    return systemctl("show","--property=ActiveState","--value")=="active"

def start_verified(dest):
    systemctl("start")
    for _ in range(3):
        if not active() or LINK.resolve(strict=True)!=dest:
            raise RuntimeError("broker startup not verified")
        time.sleep(1)

def switch(request):
    if os.geteuid()!=0:
        raise PermissionError("authorized host administrator required")
    if request.get("operation") not in ("activate-broker","rollback-broker"):
        raise ValueError("unsupported switch")
    if authorized_lifecycle_request(**request)!=request:
        raise PermissionError("authorization mismatch")
    dest=staged(request["revision"])
    previous=current()
    if previous==dest:
        if not active(): raise RuntimeError("already selected but inactive")
        return dict(request,verified=True,changed=False,health="systemd-active")
    # Inherit broker lock. Never interrupt a currently executing job.
    # No new claim can begin while this lock is held.
    fd=os.open(JOURNAL/"broker.lock",os.O_RDWR|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if any(JOURNAL.glob("*.json")):
            raise RuntimeError("unresolved broker journal")
        if not active():
            raise RuntimeError("baseline broker not active")
        systemctl("stop")
        if systemctl("show","--property=ActiveState","--value")!="inactive":
            raise RuntimeError("service stop not verified")
        if any(JOURNAL.glob("*.json")):
            raise RuntimeError("journal changed during stop")
        replace_link(dest)
    finally:
        os.close(fd)
    # New broker startup uses the same lock, so release before starting.
    try:
        start_verified(dest)
    except Exception:
        # Do not automatically mutate again: the new broker may have claimed
        # work. Existing lifecycle journal holds the operation for reconciliation.
        raise RuntimeError("activation unverified; reconcile before authorized rollback")
    return dict(request,verified=True,changed=True,
        previousRevision=previous.name.removeprefix("bars-execution-"),
        health="systemd-active")

def activate(request):
    if request.get("operation")!="activate-broker": raise ValueError("wrong adapter")
    return switch(request)

def rollback(request):
    if request.get("operation")!="rollback-broker": raise ValueError("wrong adapter")
    return switch(request)
