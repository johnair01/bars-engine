"""Run as root only after reviewing the unprivileged qualification output.
Source must be quiescent and trusted; never publish a live or adversarial staging tree.
"""
import os,sys,json,re,shutil,tempfile,stat
from pathlib import Path
from dependency_snapshot import resolve_snapshot

def main():
    if os.geteuid()!=0: raise SystemExit('root publication required')
    source,workspace,commit,image=sys.argv[1:]
    if not re.fullmatch(r'[a-f0-9]{40}',commit): raise ValueError('invalid commit')
    source=Path(source).resolve(strict=True)
    root=Path('/opt/bars-node-snapshots')
    root.mkdir(mode=0o755,exist_ok=True)
    for p in [root,*root.parents]:
        st=p.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_uid!=0 or st.st_mode & 0o022: raise ValueError('untrusted publication root')
    target=root/commit
    if target.exists() or target.is_symlink(): raise FileExistsError(target)
    temp=Path(tempfile.mkdtemp(prefix='.publish-',dir=root))
    try:
        dest=temp/commit
        shutil.copytree(source,dest,symlinks=True)
        for directory,dirs,files in os.walk(dest,followlinks=False):
            for p in [Path(directory),*(Path(directory)/n for n in dirs+files)]:
                os.chown(p,0,0,follow_symlinks=False)
                if not p.is_symlink():
                    p.chmod((p.stat().st_mode & 0o755) | 0o444 | (0o111 if p.is_dir() else 0))
        temp.chmod(0o755)
        resolve_snapshot(temp,workspace,commit,image)
        # Serialize cooperating publishers and never replace an existing snapshot.
        import fcntl
        with (root/'.publish.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            if target.exists() or target.is_symlink(): raise FileExistsError(target)
            dest.rename(target)
        print('SNAPSHOT_PUBLISHED_NOT_ACTIVATED',target)
    finally:
        shutil.rmtree(temp)
if __name__=='__main__': main()
