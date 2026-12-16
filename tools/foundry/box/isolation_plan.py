"""Construct a candidate rootless Podman execution plan; never launches jobs.
Broker must independently verify host isolation, trusted checkout, image provenance,
storage quotas and authorization before using this plan.
"""
import re
from pathlib import Path
from execution_contract import validate
from registered_jobs import match

def container_argv(raw, *, image, workspace, job_id, deps=None, browser_commit=None):
    r = validate(raw)
    if r["profile"] != "development":
        raise ValueError("host recipes cannot use the isolated development planner")
    if not isinstance(image,str) or not re.fullmatch(r"[a-z0-9./:_-]+@sha256:[0-9a-f]{64}", image):
        raise ValueError("digest-pinned image required")
    if not re.fullmatch(r"[a-z0-9-]{16,64}", job_id):
        raise ValueError("invalid job id")
    p = Path(workspace)
    if not p.is_absolute() or not p.is_dir() or p.resolve() != p or ":" in str(p) or "," in str(p):
        raise ValueError("canonical workspace required")
    cwd = (p / r["cwd"]).resolve(strict=True)
    if not cwd.is_dir() or not cwd.is_relative_to(p):
        raise ValueError("cwd escapes workspace")
    mounts = ["--mount=type=bind,src="+str(p)+",target=/workspace,ro=true"]
    if deps is not None:
        d = Path(deps)
        if r["argv"][0] != "node" or not d.is_absolute() or not d.is_dir() or d.resolve() != d or ":" in str(d) or "," in str(d):
            raise ValueError("canonical node dependencies required")
        mp = p / "node_modules"
        if not mp.is_dir() or mp.is_symlink():
            raise ValueError("node_modules mountpoint required")
        mounts.append("--mount=type=bind,src="+str(d)+",target=/workspace/node_modules,ro=true")
    browser = browser_commit is not None
    if browser:
        if match(r) != 'browser-verify-first-spark' or browser_commit != r['commit'] or deps is None:
            raise ValueError('browser profile requires registered job and verified revision')
        for name in ('.local-dev', '.next'):
            target = p / name
            if not target.is_dir() or target.is_symlink() or target.resolve() != target:
                raise ValueError('browser writable state must be isolated')
            mounts.append("--mount=type=bind,src="+str(target)+",target=/workspace/"+name+",rw=true")
    return [
        "/usr/bin/podman", "run", "--rm", "--name", "bars-"+job_id,
        "--pull=never", "--network=none", "--read-only",
        "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--userns=keep-id:uid=65532,gid=65532", "--user=65532:65532",
        "--pid=private", "--ipc=private", "--pids-limit=256" if browser else "--pids-limit=64",
        *(["--memory=3072m", "--memory-swap=3072m", "--cpus=2"] if browser else ["--memory=512m", "--memory-swap=512m", "--cpus=1"]),
        "--ulimit=nofile=1024:1024" if browser else "--ulimit=nofile=256:256", "--ulimit=core=0:0",
        "--http-proxy=false", "--unsetenv-all",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=512m" if browser else "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m",
        *(["--env=BARS_BROKER_SOURCE_COMMIT="+browser_commit, "--env=HOME=/tmp", "--env=BARS_PG_HOME=/tmp/bars-pg"] if browser else []),
        *mounts,
        "--workdir=/workspace"+("/"+r["cwd"] if r["cwd"]!="." else ""),
        "--entrypoint="+("/usr/local/bin/python3" if r["argv"][0]=="python3" else "/usr/local/bin/node"),
        image, *r["argv"][1:]
    ]
