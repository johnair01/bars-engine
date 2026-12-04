"""Construct a candidate rootless Podman execution plan; never launches jobs.
Broker must independently verify host isolation, trusted checkout, image provenance,
storage quotas and authorization before using this plan.
"""
import re
from pathlib import Path
from execution_contract import validate

def container_argv(raw, *, image, workspace, job_id, runtime_config=None):
    r = validate(raw)
    from runtime_registry import registry, select
    runtime = select(r['argv'][0], runtime_config if runtime_config is not None else registry())
    if image != runtime.image:
        raise ValueError('image does not match approved runtime')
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
    return [
        "/usr/bin/podman", "run", "--rm", "--name", "bars-"+job_id,
        "--pull=never", "--network=none", "--read-only",
        "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--userns=keep-id:uid=65532,gid=65532", "--user=65532:65532",
        "--pid=private", "--ipc=private", "--pids-limit=64",
        f"--memory={runtime.memory_mib}m", f"--memory-swap={runtime.memory_mib}m", "--cpus=1",
        "--ulimit=nofile=256:256", "--ulimit=core=0:0",
        "--http-proxy=false", "--unsetenv-all",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m",
        "--mount=type=bind,src="+str(p)+",target=/workspace,ro=true",
        "--workdir=/workspace"+("/"+r["cwd"] if r["cwd"]!="." else ""),
        "--entrypoint="+runtime.entrypoint,
        image, *r["argv"][1:]
    ]
