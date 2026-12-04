"""Offline active-job fixture for external systemd lifecycle verification."""
import json
import sys
from pathlib import Path
from broker_journal import Journal
from broker_loop import run_once

class FixtureTransport:
    def __init__(self,root):
        self.root=root
    def claim(self):
        marker=self.root/"claimed"
        if marker.exists():
            raise RuntimeError("duplicate claim forbidden")
        marker.touch(exist_ok=False)
        return json.loads((self.root/"job.json").read_text())
    def heartbeat(self,claim):
        return True
    def complete(self,claim,receipt):
        raise RuntimeError("unexpected completion before crash")

def main():
    root=Path(sys.argv[1]).resolve(strict=True)
    job=json.loads((root/"job.json").read_text())
    run_once(FixtureTransport(root),Journal(root/"journal"),root/"mirror.git",
             root/"staging",{job["basis"]["request"]["commit"]})
    raise RuntimeError("fixture returned before external crash")

if __name__=="__main__":
    main()
