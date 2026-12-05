import hashlib,json,subprocess,sys,time,platform
from pathlib import Path
root=Path(__file__).resolve().parent
files={'blob_store.py':'3664d942dbd817464c1712125f058fc85bf255bd','test_blob_store.py':'7888551916b3e0bfcbe53a9668714d67fa37ddd2','test_blob_process.py':'baca348b02ec076c99486981c1ed752a0e202f30'}
def blob(p):
 b=p.read_bytes();return hashlib.sha1(f'blob {len(b)}\0'.encode()+b).hexdigest()
actual={k:blob(root/k) for k in files}
if actual!=files: raise SystemExit('source mismatch')
cmd=[sys.executable,'-m','unittest','-v','test_blob_store','test_blob_process'];start=time.monotonic();p=subprocess.run(cmd,cwd=root,capture_output=True,text=True,timeout=90)
r=dict(revision='de4d1116408a0d6bb94ae3b17783c708452a4bbc',sources=actual,command=cmd,python=sys.version,platform=platform.platform(),exitCode=p.returncode,elapsedSeconds=time.monotonic()-start,stdout=p.stdout,stderr=p.stderr)
(root/'factory-receipt.json').write_text(json.dumps(r,indent=2));print(json.dumps(r,indent=2));sys.exit(p.returncode)
