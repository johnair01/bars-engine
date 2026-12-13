"""Separately authorized lifecycle claimant using the existing gateway queue.
No installation, daemon registration or credential creation by this module.
Run only in a reviewed administrator context with separate credentials.
"""
import hashlib
import json
import os
import re
from pathlib import Path
from broker_transport import Transport, LeaseGuard
from broker_journal import Journal
from broker_lifecycle import Lifecycle
from broker_lifecycle_local import stage, activate, rollback, JOURNAL

OPS=("stage-broker","activate-broker","rollback-broker")

def request_from_claim(job):
    if not isinstance(job,dict) or job.get("attempts")!=1 or not isinstance(job.get("claimedBy"),str) or not job["claimedBy"].startswith("box-lifecycle-001:"):
        raise PermissionError("separate lifecycle claim required")
    b=job["basis"]
    q=b["request"]
    if set(q)!={"repository","commit","profile","argv","cwd","timeout","idempotencyKey"} or q["repository"]!="johnair01/bars-engine" or q["profile"]!="broker-lifecycle" or q["cwd"]!="." or q["timeout"]!=300:
        raise PermissionError("invalid lifecycle profile")
    if not isinstance(q["argv"],list) or len(q["argv"])!=1 or q["argv"][0] not in OPS:
        raise PermissionError("unsupported lifecycle operation")
    if not re.fullmatch(r"[a-f0-9]{40}",q["commit"]) or not re.fullmatch(r"[a-zA-Z0-9-]{16,128}",q["idempotencyKey"]) or not re.fullmatch(r"[a-f0-9]{64}",b["requester"]):
        raise PermissionError("invalid lifecycle identity")
    ordered={k:q[k] for k in ("repository","commit","profile","argv","cwd","timeout","idempotencyKey")}
    fingerprint=hashlib.sha256(json.dumps(ordered,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()
    if fingerprint!=b["fingerprint"]:
        raise PermissionError("request fingerprint mismatch")
    # Target is fixed for this worker; local administrator policy must match
    # the authenticated OAuth requester hash assigned by the existing gateway.
    return dict(principal=b["requester"],target="box-001",operation=q["argv"][0],revision=q["commit"],idempotencyKey=q["idempotencyKey"])

def run_once(transport, journal_root=JOURNAL):
    if os.geteuid()!=0:
        raise PermissionError("separate authorized administrator context required")
    job=transport.claim()
    if job is None: return None
    request=request_from_claim(job)
    claim=dict(id=job["id"],claimant=job["claimedBy"],attempt=job["attempts"])
    # TLS response from the configured gateway and separate role credential
    # are the trust boundary, not an arbitrary local request body.
    def authenticate(envelope):
        if envelope is not job: raise PermissionError("unbound claim")
        return dict(request)
    with LeaseGuard(transport,claim) as lease:
        if lease.lost.is_set(): raise RuntimeError("lease lost before operation")
        result=Lifecycle(journal_root,authenticate,stage,activate,rollback).execute(job)
        if lease.lost.is_set(): raise RuntimeError("lease lost; durable local receipt retained")
        receipt=dict(backend="host-lifecycle",outcome="succeeded",cleanupConfirmed=True,
          jobId=claim["id"],claimant=claim["claimant"],attempt=claim["attempt"],
          commit=request["revision"],recipeRevision=request["revision"],operation=request["operation"],
          requestFingerprint=job["basis"]["fingerprint"],evidence=result["evidence"],lifecycleReceiptSha256=result["receiptSha256"])
        receipt["receiptSha256"]=hashlib.sha256(json.dumps(receipt,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode()).hexdigest()
        if not transport.complete(claim,receipt): raise RuntimeError("completion not acknowledged")
        return receipt

def main():
    if os.geteuid()!=0: raise PermissionError("administrator required")
    # Only administrator-provisioned systemd credential; no fallback to ordinary token.
    token=(Path(os.environ["CREDENTIALS_DIRECTORY"])/"lifecycle-token").read_text().strip()
    if not re.fullmatch(r"[a-f0-9]{64}",token): raise ValueError("invalid lifecycle credential")
    result=run_once(Transport(token))
    if result is not None: print(json.dumps(result,sort_keys=True))

if __name__=="__main__":
    main()
