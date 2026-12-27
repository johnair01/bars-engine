"""Recover interrupted jobs only after independently established runtime quiescence."""
import re
from broker_receipt import bind_receipt
from execution_evidence import seal_receipt

def reconcile(record, *, confirm_quiescence, image):
    claim=record['claim']
    name=record['container']
    if not re.fullmatch(r'bars-[a-f0-9]{32}',name):
        raise ValueError('invalid container identity')
    if record['state'] not in ('claimed','launching','stopping'):
        raise ValueError('invalid recovery state')
    # The caller must establish that the old launcher cannot create a container
    # after this check, as well as absence of the container and descendants.
    if confirm_quiescence(name) is not True:
        raise RuntimeError('runtime quiescence unconfirmed')
    receipt=seal_receipt(dict(backend='podman',outcome='infrastructure_error',
        exitCode=None,cleanupConfirmed=True,streams=None,
        recovery=dict(reason='broker interrupted',logsAvailable=False)))
    return bind_receipt(receipt,job_id=claim['id'],claimant=claim['claimant'],
        attempt=claim['attempt'],commit=record['commit'],
        fingerprint=record['fingerprint'],image=image)
