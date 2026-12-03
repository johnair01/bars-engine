"""Trusted broker-side workspace preparation; no job code runs here."""
import os
import re
import subprocess
import tempfile
from pathlib import Path
from contextlib import contextmanager

def git(mirror, *args):
    return subprocess.check_output(
        ['/usr/bin/git','--git-dir='+str(mirror),'-c','core.hooksPath=/dev/null',*args],
        env={'PATH':'/usr/bin:/bin','HOME':'/nonexistent','GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_NO_REPLACE_OBJECTS':'1','GIT_TERMINAL_PROMPT':'0'},
        timeout=60)

@contextmanager
def prepare_workspace(mirror, staging, commit, approved_commits):
    if not isinstance(commit,str) or not re.fullmatch('[a-f0-9]{40}',commit) or commit not in approved_commits:
        raise ValueError('commit not approved')
    mirror=Path(mirror).resolve(strict=True)
    staging=Path(staging).resolve(strict=True)
    if git(mirror,'rev-parse','--verify',commit+'^{commit}').decode().strip()!=commit:
        raise ValueError('commit mismatch')
    # Reject symlinks and gitlinks rather than following external references.
    tree=git(mirror,'ls-tree','-rz',commit)
    for entry in tree.split(b'\0'):
        if entry and not entry.startswith((b'100644 blob ',b'100755 blob ')):
            raise ValueError('unsupported tree entry')
    with tempfile.TemporaryDirectory(prefix='job-',dir=staging) as directory:
        workspace=Path(directory)
        # Git archive honors export-ignore; verify the resulting tree before use.
        archive=git(mirror,'archive','--format=tar',commit)
        import io,tarfile
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            for member in tar.getmembers():
                target=workspace/member.name
                if not target.resolve().is_relative_to(workspace) or not (member.isfile() or member.isdir()):
                    raise ValueError('unsafe archive member')
            tar.extractall(workspace,filter='data')
        yield workspace
