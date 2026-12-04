import os
import tempfile
import unittest
import multiprocessing
from pathlib import Path
from unittest.mock import patch
from pydantic import ValidationError
from artifact_staging import Registration, Registry, StageInput, StageRequest, Stager
from blob_store import BlobStore

REV='a'*40
class Policy:
    def __init__(self): self.allowed={'alice'}; self.fence=1; self.revision=REV; self.calls=0; self.revoke_at=0
    def validate_claim(self, req):
        if req.fence != self.fence or req.revision != self.revision: raise PermissionError('stale or wrong revision')
    def authorize(self, req, reg):
        self.calls+=1
        if self.calls == self.revoke_at: self.allowed.clear()
        if req.requester not in self.allowed or req.requester != reg.owner: raise PermissionError('denied')
        return 'decision-1'

class StageTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        root=Path(self.tmp.name); self.blobdir=root/'blobs'; self.blobdir.mkdir(mode=0o700)
        self.out=root/'stage'; self.out.mkdir(mode=0o700)
        self.blobs=BlobStore(self.blobdir); self.addCleanup(self.blobs.close)
        self.regdir=root/'registry'; self.regdir.mkdir(mode=0o700)
        self.registry=Registry(self.regdir); self.policy=Policy()
        self.stager=Stager(self.out,self.blobs,self.registry,self.policy,100)
        obj=self.blobs.put(b'hello'); self.digest=obj['sha256']
        self.reg=Registration(registration_id='a',sha256=self.digest,bytes=5,media_type='text/plain',source_id='src',owner='alice',provenance='fixture',policy_reference='p')
        self.registry.register(self.reg)
    def request(self, **changes):
        data=dict(requester='alice',job_id='job-1',revision=REV,fence=1,inputs=(StageInput(registration_id='a',destination='input.txt'),)); data.update(changes)
        return StageRequest(**data)
    def test_staging_and_exact_replay(self):
        r=self.stager.stage(self.request()); self.assertEqual(r['inputs'][0]['sha256'],self.digest)
        f=self.out/'job-1'/'input.txt'; self.assertEqual(f.read_bytes(),b'hello'); self.assertEqual(f.stat().st_mode & 0o777,0o400)
        self.assertEqual(self.stager.stage(self.request()), r)
        self.policy.allowed.clear()
        with self.assertRaises(PermissionError): self.stager.stage(self.request())
    def test_same_digest_separate_owners(self):
        self.registry.register(self.reg.model_copy(update={'registration_id':'b','owner':'bob'}))
        with self.assertRaises(PermissionError): self.stager.stage(self.request(inputs=(StageInput(registration_id='b',destination='x'),)))
        self.assertEqual(list(self.out.iterdir()),[])
    def test_denials_and_no_partial_publication(self):
        for kwargs in ({'requester':'mallory'},{'fence':2},{'revision':'b'*40}):
            with self.assertRaises(PermissionError): self.stager.stage(self.request(**kwargs))
        self.policy.revoke_at=self.policy.calls+2
        with self.assertRaises(PermissionError): self.stager.stage(self.request())
        self.assertEqual(list(self.out.iterdir()),[])
    def test_duplicate_and_invalid_paths(self):
        with self.assertRaises(ValueError): self.stager.stage(self.request(inputs=(StageInput(registration_id='a',destination='x'),StageInput(registration_id='a',destination='x'))))
        for p in ('../escape','/absolute','a/b','..'):
            with self.assertRaises(ValidationError): StageInput(registration_id='a',destination=p)
    def test_corruption_and_quota(self):
        self.stager.max_bytes=4
        with self.assertRaisesRegex(ValueError,'quota'): self.stager.stage(self.request())
        self.stager.max_bytes=100
        os.chmod(self.blobdir/self.digest,0o600); (self.blobdir/self.digest).write_bytes(b'xxxxx')
        with self.assertRaisesRegex(ValueError,'integrity'): self.stager.stage(self.request())
        self.assertEqual(list(self.out.iterdir()),[])
    def test_unknown_and_immutable(self):
        with self.assertRaises(ValueError): self.registry.register(self.reg)
        with self.assertRaises(KeyError): self.stager.stage(self.request(inputs=(StageInput(registration_id='missing',destination='x'),)))
        with self.assertRaises(ValidationError): self.reg.owner='bob'
    def test_interrupted_write_removes_private_workspace(self):
        with patch('artifact_staging.os.fsync', side_effect=OSError('interrupted')):
            with self.assertRaisesRegex(OSError, 'interrupted'):
                self.stager.stage(self.request())
        self.assertEqual(list(self.out.iterdir()), [])
    def test_symlink_root_rejected(self):
        link=self.out.parent/'link'; link.symlink_to(self.out, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'private canonical'):
            Stager(link,self.blobs,self.registry,self.policy,100)
    def test_registry_survives_reopen(self):
        reopened = Registry(self.regdir)
        self.assertEqual(reopened.get('a'), self.reg)
        with self.assertRaises(ValueError): reopened.register(self.reg)

    def test_processes_cannot_publish_same_job(self):
        ctx = multiprocessing.get_context('fork')
        barrier, results = ctx.Barrier(2), ctx.Queue()
        def worker():
            try:
                stager = Stager(self.out, self.blobs, Registry(self.regdir), Policy(), 100)
                barrier.wait(timeout=5)
                stager.stage(self.request())
                results.put('published')
            except BaseException as exc:
                results.put('error:' + repr(exc))
        processes = [ctx.Process(target=worker) for _ in range(2)]
        for p in processes: p.start()
        for p in processes: p.join(10)
        for p in processes:
            if p.is_alive(): p.terminate(); p.join(); self.fail('staging child hung')
            self.assertEqual(p.exitcode, 0)
        self.assertCountEqual([results.get(timeout=2), results.get(timeout=2)], ['published', 'published'])
        self.assertEqual((self.out/'job-1'/'input.txt').read_bytes(), b'hello')

    def test_replay_rejects_changed_contents(self):
        self.stager.stage(self.request())
        target = self.out/'job-1'/'input.txt'
        target.chmod(0o600); target.write_bytes(b'wrong')
        with self.assertRaisesRegex(ValueError, 'staged input changed'):
            self.stager.stage(self.request())

if __name__=='__main__': unittest.main()
