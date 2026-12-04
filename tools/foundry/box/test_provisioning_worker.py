import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from provisioning_queue import Queue
from provisioning_worker import run_once

class WorkerTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.q=Queue(self.root/'queue.db')
        self.addCleanup(self.q.db.close)
        self.job=self.q.submit('alice',dict(instrument='node-development',recipe='first-light-002',revision='a'*40,idempotencyKey='qualification-0001'))
        self.recipe=self.root/'recipe.sh'
    def run_recipe(self,body,timeout=5):
        self.recipe.write_text(body)
        with patch('provisioning_worker.os.geteuid',return_value=1000),patch.dict(os.environ,{'USER':'fixture'}):
            return run_once(self.q,self.recipe,'fixture-image',timeout)
    def test_success(self):
        self.assertTrue(self.run_recipe('echo qualified'))
        result=self.q.status('alice',self.job['id'])
        self.assertEqual(result['state'],'done')
        self.assertEqual(result['receipt']['logs']['text'],'qualified\n')
        self.assertFalse(result['receipt']['activated'])
    def test_failure(self):
        self.run_recipe('echo failed; exit 7')
        self.assertEqual(self.q.status('alice',self.job['id'])['receipt']['exitCode'],7)
        self.assertEqual(self.q.status('alice',self.job['id'])['state'],'failed')
    def test_timeout(self):
        with self.assertRaises(TimeoutError):
            self.run_recipe('sleep 30',0.2)
        self.assertEqual(self.q.quarantine(),1)
        self.assertEqual(self.q.status('alice',self.job['id'])['state'],'held')
