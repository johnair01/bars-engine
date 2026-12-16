"""Lifecycle orchestration for the existing installer.
No network listener, privilege grant, shell, or caller-controlled adapter.
Host composition must supply independently authenticated transport and reviewed
activation/rollback adapters. An interrupted operation requires reconciliation.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
from broker_journal import Journal
from installer import authorized_lifecycle_request

class Lifecycle:
    def __init__(self, root, authenticate, stage, activate, rollback):
        self.journal = Journal(root)
        self.authenticate = authenticate
        self.adapters = {"stage-broker": stage, "activate-broker": activate,
                         "rollback-broker": rollback}

    def execute(self, envelope):
        # authenticate is a trusted host composition dependency, not a request
        # field. It must verify identity and bind the entire operation payload.
        request = self.authenticate(envelope)
        if not isinstance(request, dict) or set(request) != {"principal","target","operation","revision","idempotencyKey"}:
            raise ValueError("invalid authenticated lifecycle request")
        if request["operation"] not in self.adapters:
            raise ValueError("unknown operation")
        key = request["idempotencyKey"]
        path = self.journal.path(key)
        intent = {k:v for k,v in request.items() if k != "idempotencyKey"}
        fingerprint = hashlib.sha256(json.dumps(request,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
        with (self.journal.root / "lifecycle.lock").open("a") as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            # Recheck permission even on replay; revoked callers cannot read receipts.
            approved = authorized_lifecycle_request(**intent)
            if approved != intent:
                raise PermissionError("authorization binding mismatch")
            if path.exists():
                prior = json.loads(path.read_text())
                if prior.get("fingerprint") != fingerprint:
                    raise ValueError("idempotency conflict")
                if prior.get("state") != "complete":
                    raise RuntimeError("interrupted lifecycle requires reconciliation")
                return prior["receipt"]
            # No different request can overtake unresolved host mutation.
            for _, record in self.journal.unresolved():
                if record.get("state") != "complete":
                    raise RuntimeError("unresolved lifecycle operation")
            record = dict(state="started",fingerprint=fingerprint,request=request)
            self.journal.save(key,record)
            # Any exception leaves a durable started record. Do not retry.
            result = self.adapters[intent["operation"]](dict(intent))
            if not isinstance(result,dict) or result.get("verified") is not True or result.get("revision") != intent["revision"] or result.get("operation") != intent["operation"]:
                raise RuntimeError("operation evidence missing or mismatched")
            receipt = dict(request=request,evidence=result)
            receipt["receiptSha256"] = hashlib.sha256(json.dumps(receipt,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
            self.journal.save(key,dict(record,state="complete",receipt=receipt))
            return receipt
