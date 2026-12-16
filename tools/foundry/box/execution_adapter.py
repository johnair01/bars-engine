"""Backend-neutral supervisor. Backend must enforce isolation and bounded calls."""
from execution_evidence import StreamEvidence, seal_receipt

def supervise(backend, *, timeout, clock, cancelled, persist, limit=65536, stdout_tail_limit=0):
    streams = {k: StreamEvidence(limit, stdout_tail_limit if k == 'stdout' else 0) for k in ('stdout', 'stderr')}
    start = clock()
    outcome = None
    code = None
    try:
        while outcome is None:
            if cancelled():
                outcome = 'cancelled'
                break
            if clock() - start >= timeout:
                outcome = 'timeout'
                break
            chunks, code = backend.poll()
            for name, chunk in chunks:
                streams[name].feed(chunk)
            if code is not None:
                outcome = 'succeeded' if code == 0 else 'failed'
    except Exception:
        outcome = 'infrastructure_error'
    try:
        persist(outcome)
    finally:
        cleaned = backend.stop_and_confirm()
    if not cleaned:
        raise RuntimeError('cleanup unconfirmed; retain claim')
    for name, chunk in backend.drain():
        streams[name].feed(chunk)
    return seal_receipt(dict(outcome=outcome, exitCode=code, cleanupConfirmed=True,
                             backend=backend.kind, streams={k:v.snapshot() for k,v in streams.items()}))
