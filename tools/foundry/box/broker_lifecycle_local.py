"""Compose the existing installer and host switch using an administrator-owned
local admission envelope. No new service, network listener or privilege grant.
The envelope is deposited by an authorized operator; it is not a ChatGPT
transport and must not be represented as one.
"""
import json
import os
import re
from pathlib import Path
from broker_lifecycle import Lifecycle
from installer import _trusted_json, stage_authorized_broker
from broker_host_switch import activate, rollback, staged

ADMISSIONS = Path("/etc/bars-execution/activation/admitted")
JOURNAL = Path("/var/lib/bars-execution/activation")
SCRIPT = Path("/usr/local/lib/bars-execution/stage-broker.sh")

def admit(envelope):
    if not isinstance(envelope,dict) or set(envelope)!={"admissionId"}:
        raise ValueError("admission reference only")
    key=envelope["admissionId"]
    if not isinstance(key,str) or not re.fullmatch(r"[a-zA-Z0-9-]{16,128}",key):
        raise ValueError("invalid admission identity")
    request=_trusted_json(ADMISSIONS,key+".json")
    if not isinstance(request,dict) or request.get("idempotencyKey")!=key:
        raise PermissionError("admission identity mismatch")
    return request

def stage(request):
    result=stage_authorized_broker(principal=request["principal"],
        target=request["target"],revision=request["revision"],
        installed_stage_script=SCRIPT)
    staged(request["revision"])
    return dict(result,verified=True)

def execute(admission_id):
    if os.geteuid()!=0:
        raise PermissionError("administrator-owned lifecycle context required")
    return Lifecycle(JOURNAL,admit,stage,activate,rollback).execute(
        {"admissionId":admission_id})
