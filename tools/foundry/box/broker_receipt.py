"""Bind execution evidence to a fenced claim before publication."""
import re
from execution_evidence import seal_receipt

def bind_receipt(receipt, *, job_id, claimant, attempt, commit, fingerprint, image, artifacts=None):
    if receipt.get('cleanupConfirmed') is not True or receipt.get('backend')!='podman':
        raise ValueError('unconfirmed cleanup')
    if not isinstance(attempt,int) or isinstance(attempt,bool) or attempt<1:
        raise ValueError('invalid attempt')
    if not re.fullmatch('[a-f0-9]{40}',commit) or not re.fullmatch('[a-f0-9]{64}',fingerprint):
        raise ValueError('invalid provenance')
    if not job_id or not claimant or not re.fullmatch('[a-z0-9./:_-]+@sha256:[a-f0-9]{64}',image):
        raise ValueError('invalid claim or image')
    original=dict(receipt)
    digest=original.pop('receiptSha256',None)
    if seal_receipt(original)['receiptSha256']!=digest:
        raise ValueError('supervisor receipt hash mismatch')
    bound=dict(original,jobId=job_id,claimant=claimant,attempt=attempt,
        commit=commit,requestFingerprint=fingerprint,image=image,supervisorReceiptSha256=digest)
    if artifacts is not None:
        bound['browserArtifacts']=artifacts
    return seal_receipt(bound)
