"""Construct a candidate rootless Podman execution plan; never launches jobs.
Broker must independently verify host isolation, trusted checkout, image provenance,
storage quotas and authorization before using this plan.
"""
import re
from pathlib import Path
from execution_contract import validate

def container_argv(raw, *, image, workspace, job_id, dependencies=None):
    r = validate(raw)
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
    node = r['argv'][0] == 'node'
    memory = '2048m' if node else '512m'
    mounts = []
    if dependencies is not None:
        d = Path(dependencies)
        if not node or not d.is_absolute() or d.resolve(strict=True) != d or not d.is_dir() or any(c in str(d) for c in ':,'):
            raise ValueError('invalid dependency mount')
        mounts = ['--mount=type=bind,src='+str(d)+',target=/workspace/node_modules,ro=true']
    return [
        "/usr/bin/podman", "run", "--rm", "--name", "bars-"+job_id,
        "--pull=never", "--network=none", "--read-only",
        "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--userns=keep-id:uid=65532,gid=65532", "--user=65532:65532",
        "--pid=private", "--ipc=private", "--pids-limit=64",
        "--memory="+memory, "--memory-swap="+memory, "--cpus=1",
        "--ulimit=nofile=256:256", "--ulimit=core=0:0",
        "--http-proxy=false", "--unsetenv-all",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m",
        *(["--env=NODE_OPTIONS=--max-old-space-size=1536"] if node else []),
        "--mount=type=bind,src="+str(p)+",target=/workspace,ro=true",
        *mounts,
        "--workdir=/workspace"+("/"+r["cwd"] if r["cwd"]!="." else ""),
        "--entrypoint="+("/usr/local/bin/python3" if r["argv"][0]=="python3" else "/usr/local/bin/node"),
        image, *r["argv"][1:]
    ]
