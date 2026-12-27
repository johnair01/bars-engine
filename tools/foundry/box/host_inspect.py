"""Fixed read-only host recipe. Runs only in the approved installed broker, never checkout code.
No caller-supplied argv, paths, env, secrets, shell, sudo, or raw journal content.
"""
import json
import os
import re
import shutil
import socket
import subprocess
import time
from execution_contract import validate
from execution_evidence import StreamEvidence, seal_receipt

UNITS=("bars-execution-broker.service","box-agent-dispatch.service",
       "box-calrunian-worker.service","foundry-worker.service")
PROPERTIES=("LoadState","ActiveState","SubState")

def unit_status(unit, timeout):
    if unit not in UNITS:
        raise ValueError("unknown unit")
    argv=["/usr/bin/systemctl","--no-pager","show",
          *["--property="+p for p in PROPERTIES],"--",unit]
    try:
        result=subprocess.run(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL,env={"PATH":"/usr/bin:/bin","LANG":"C"},
                              timeout=timeout,check=False)
    except (OSError,subprocess.TimeoutExpired):
        return {"status":"unavailable","exitCode":None}
    if len(result.stdout)>4096:
        return {"status":"invalid-output","exitCode":result.returncode}
    values={}
    for line in result.stdout.decode("utf-8",errors="replace").splitlines():
        key,sep,value=line.partition("=")
        if sep and key in PROPERTIES and re.fullmatch(r"[a-z0-9-]{1,40}",value):
            values[key]=value
    return {"status":"ok" if len(values)==len(PROPERTIES) else "unavailable",
            "exitCode":result.returncode,"properties":values}

def execute_host_inspection(raw,claim,fingerprint,cancelled):
    r=validate(raw)
    if r["profile"]!="host-inspect" or os.geteuid()==0:
        raise ValueError("unprivileged host recipe required")
    if not re.fullmatch(r"[a-f0-9]{64}",fingerprint):
        raise ValueError("invalid request fingerprint")
    if not claim.get("id") or not claim.get("claimant") or type(claim.get("attempt")) is not int or claim["attempt"]<1:
        raise ValueError("invalid claim")
    deadline=time.monotonic()+r["timeout"]
    data={"recipe":"host-inspect-v1","host":socket.gethostname(),"uid":os.geteuid(),
          "cpuCount":os.cpu_count(),"disk":{},"memoryKiB":{},"units":{}}
    try:
        disk=shutil.disk_usage("/")
        data["disk"]={"total":disk.total,"used":disk.used,"free":disk.free}
        with open("/proc/meminfo","r",encoding="ascii") as src:
            for line in src.read(16384).splitlines():
                m=re.fullmatch(r"(MemTotal|MemAvailable):\s+(\d+) kB",line)
                if m: data["memoryKiB"][m[1]]=int(m[2])
    except (OSError,ValueError):
        data["inventoryError"]="resource metadata unavailable"
    outcome="succeeded"
    for unit in UNITS:
        remaining=deadline-time.monotonic()
        if cancelled(): outcome="cancelled"; break
        if remaining<=0: outcome="timeout"; break
        data["units"][unit]=unit_status(unit,min(2,remaining))
    if cancelled(): outcome="cancelled"
    elif time.monotonic()>=deadline: outcome="timeout"
    elif outcome=="succeeded" and (data.get("inventoryError") or any(v["status"]!="ok" for v in data["units"].values())):
        outcome="failed"
    streams={k:StreamEvidence() for k in ("stdout","stderr")}
    streams["stdout"].feed((json.dumps(data,sort_keys=True)+"\n").encode())
    return seal_receipt(dict(backend="host-readonly",outcome=outcome,
        exitCode=0 if outcome=="succeeded" else 1 if outcome=="failed" else None,
        cleanupConfirmed=True,streams={k:v.snapshot() for k,v in streams.items()},
        jobId=claim["id"],claimant=claim["claimant"],attempt=claim["attempt"],
        commit=r["commit"],recipeRevision=r["commit"],requestFingerprint=fingerprint))
