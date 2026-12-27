"""Offline restart proof using real journal and broker loop, no production transport."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from broker_journal import Journal
from broker_loop import run_once
from execution_evidence import seal_receipt

class Transport:
    def __init__(self,root):
        self.root=root
    def claim(self):
        raise AssertionError("recovery must precede new claims")
    def complete(self,claim,receipt):
        target=self.root/"accepted.json"
        payload=json.dumps(dict(claim=claim,receipt=receipt),sort_keys=True)
        if target.exists():
            assert target.read_text()==payload
            return True
        target.write_text(payload)
        # Simulate server acceptance followed by lost acknowledgement.
        os._exit(73)

def child(root):
    journal=Journal(root/"journal")
    assert run_once(Transport(root),journal,None,None,set())
    assert not journal.unresolved()

def main():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        (root/"journal").mkdir(mode=0o700)
        journal=Journal(root/"journal")
        claim=dict(id="proof-1",claimant="fixture:1",attempt=1)
        receipt=seal_receipt(dict(jobId="proof-1",backend="podman",cleanupConfirmed=True,outcome="succeeded"))
        journal.save("proof-1",dict(state="receipt",claim=claim,receipt=receipt,container="bars-"+"a"*32))
        argv=[sys.executable,"-B",__file__,str(root)]
        assert subprocess.run(argv).returncode==73
        assert journal.unresolved()
        assert subprocess.run(argv).returncode==0
        assert not journal.unresolved()
        assert json.loads((root/"accepted.json").read_text())["receipt"]==receipt
        print("BROKER_RECEIPT_RESTART_PASS")

if __name__=="__main__":
    child(Path(sys.argv[1])) if len(sys.argv)>1 else main()
