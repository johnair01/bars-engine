"""Persistent polling entrypoint; fail closed on unresolved nonreceipt recovery."""
import os
import re
import time
from pathlib import Path
from broker_journal import Journal
from broker_transport import Transport
from broker_loop import run_once
from broker_startup import startup_cleanup

def main():
    if os.geteuid()==0:
        raise RuntimeError("broker must be unprivileged")
    root=Path(os.environ["BOX_EXECUTION_STATE"]).resolve(strict=True)
    config=Path(os.environ["BOX_EXECUTION_APPROVALS"])
    approved=frozenset(config.read_text().split())
    if not approved or any(len(x)!=40 or any(c not in "0123456789abcdef" for c in x) for x in approved):
        raise ValueError("invalid approved commit list")
    dependency_root=None
    node_image=None
    node_commits=frozenset()
    if os.environ.get('BOX_EXECUTION_NODE_ENABLED')=='1':
        dependency_root=Path(os.environ['BOX_EXECUTION_DEPENDENCIES']).resolve(strict=True)
        node_image=os.environ.get('BOX_EXECUTION_NODE_IMAGE','')
        node_commits=frozenset(Path(os.environ['BOX_EXECUTION_NODE_APPROVALS']).read_text().split())
        if not re.fullmatch(r'docker\.io/library/node@sha256:[a-f0-9]{64}',node_image) or not node_commits or any(not re.fullmatch(r'[a-f0-9]{40}',c) for c in node_commits):
            raise ValueError('invalid Node configuration')
    token=(Path(os.environ["CREDENTIALS_DIRECTORY"])/"broker-token").read_text().strip()
    transport=Transport(token)
    journal=Journal(root/"journal")
    startup_cleanup(journal)
    while True:
        worked=run_once(transport,journal,root/"mirror.git",root/"staging",approved,node_image=node_image,node_commits=node_commits,dependency_root=dependency_root)
        if not worked:
            time.sleep(5)

if __name__=="__main__":
    main()
