"""Candidate visual discipline adapter for the existing Foreman acceptance boundary.
Trusted readers must be injected by the authenticated host, never by MCP callers.
This module does not provide authentication, artifact retrieval or publication authority.
"""
from dataclasses import dataclass
from typing import Callable, Literal
import re

SHA = re.compile(r"[0-9a-f]{64}")
REV = re.compile(r"[0-9a-f]{40}")
def valid_hash(value):
    return isinstance(value, str) and SHA.fullmatch(value) is not None

@dataclass(frozen=True)
class VisualContext:
    cycle: str
    source: str
    contract: str
    reference: str
    previous: str
    camera: str
    def __post_init__(self):
        if not all(isinstance(v,str) and v.strip() for v in (self.cycle,self.camera)):
            raise ValueError("cycle and camera required")
        if not isinstance(self.source,str) or not REV.fullmatch(self.source):
            raise ValueError("exact source revision required")
        if not all(valid_hash(v) for v in (self.contract,self.reference,self.previous)):
            raise ValueError("content identities required")

@dataclass(frozen=True)
class Attestation:
    cycle: str
    source: str
    contract: str
    before: str
    render: str | None = None
    after: str = ""
    disposition: Literal["retain","repair","reject",""] = ""

@dataclass(frozen=True)
class Decision:
    status: Literal["held","active","eligible"]
    next: str
    code: str | None = None
    disposition: str | None = None

def evaluate(ctx: VisualContext, evidence: Attestation, artifact: Callable, delivery: Callable) -> Decision:
    """Readers must look up persisted artifact metadata and delivery receipts.
    Neither existence nor delivery proves perceptual understanding.
    """
    def hold(code, next): return Decision("held",next,code)
    if not isinstance(ctx,VisualContext) or not isinstance(evidence,Attestation):
        return hold("missing_context","inherit")
    if (evidence.cycle,evidence.source,evidence.contract)!=(ctx.cycle,ctx.source,ctx.contract):
        return hold("stale_context","inherit")
    def actual(identity,kind):
        if not valid_hash(identity): return None
        a=artifact(identity)
        return a if isinstance(a,dict) and a.get("sha256")==identity and a.get("kind")==kind and a.get("bytesVerified") is True else None
    def delivered(identity,phase):
        r=delivery(ctx.cycle,ctx.contract,identity,phase)
        return isinstance(r,dict) and all(r.get(k)==v for k,v in dict(cycle=ctx.cycle,contract=ctx.contract,sha256=identity,phase=phase).items()) and r.get("pixelsDelivered") is True
    if not actual(ctx.reference,"reference") or not delivered(ctx.reference,"before"):
        return hold("reference_missing","retrieve_reference")
    previous=actual(ctx.previous,"render")
    if not previous or previous.get("camera")!=ctx.camera or not delivered(ctx.previous,"before") or not isinstance(evidence.before,str) or not evidence.before.strip():
        return hold("baseline_missing","inspect_baseline")
    if evidence.render is None:
        return Decision("active","manufacture_and_render")
    r=actual(evidence.render,"render")
    if not r or evidence.render==ctx.previous or any(r.get(k)!=v for k,v in dict(cycle=ctx.cycle,source=ctx.source,camera=ctx.camera).items()):
        return hold("render_invalid","render_actual_geometry")
    if not delivered(ctx.reference,"after") or not delivered(evidence.render,"after") or not isinstance(evidence.after,str) or not evidence.after.strip():
        return hold("comparison_missing","inspect_reference_and_render")
    if evidence.disposition not in ("retain","repair","reject"):
        return hold("disposition_missing","record_disposition")
    return Decision("eligible","trusted_qualification",disposition=evidence.disposition)

def acceptance(base_accept, load_context, load_attestation, artifact, delivery):
    """Compose with Undertakings.complete's existing accept callback.
    Existing semantic checks stay mandatory. A reject/repair evaluation is
    recordable research, but cannot qualify the manufactured asset.
    Host must bind context/attestation lookup to verified request and receipt.
    """
    def accept(request, receipt):
        if base_accept(request,receipt) is not True: return False
        ctx=load_context(request,receipt)
        if not isinstance(ctx,VisualContext) or ctx.source!=request.get("commit"):
            return False
        decision=evaluate(ctx,load_attestation(request,receipt),artifact,delivery)
        return decision.status=="eligible" and decision.disposition=="retain"
    return accept
