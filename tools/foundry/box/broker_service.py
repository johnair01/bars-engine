"""Persistent polling entrypoint; fail closed on unresolved nonreceipt recovery."""
import os
import time
from pathlib import Path
from broker_journal import Journal
from broker_transport import Transport
from broker_loop import run_once
from broker_startup import startup_cleanup
from runtime_registry import registry

def main():
    if os.geteuid()==0:
        raise RuntimeError("broker must be unprivileged")
    root=Path(os.environ["BOX_EXECUTION_STATE"]).resolve(strict=True)
    config=Path(os.environ["BOX_EXECUTION_APPROVALS"])
    approved=frozenset(config.read_text().split())
    if not approved or any(len(x)!=40 or any(c not in "0123456789abcdef" for c in x) for x in approved):
        raise ValueError("invalid approved commit list")
    token=(Path(os.environ["CREDENTIALS_DIRECTORY"])/"broker-token").read_text().strip()
    transport=Transport(token)
    journal=Journal(root/"journal")
    runtimes = registry(os.environ.get('BOX_EXECUTION_NODE_IMAGE'))
    startup_cleanup(journal)
    while True:
        worked=run_once(transport,journal,root/"mirror.git",root/"staging",approved,runtime_config=runtimes)
        if not worked:
            time.sleep(5)

if __name__=="__main__":
    main()
