import unittest
from release_preflight import readiness


class ReleaseTests(unittest.TestCase):
    def test_all(self):
        r = 'a'*40
        self.assertTrue(readiness(r, [r], [r], [r], r)['ready'])

    def test_each_gate(self):
        r = 'a'*40
        for i, key in enumerate(('gateway_grant', 'trusted_mirror', 'broker_allowlist', 'independent_review')):
            args = [[r], [r], [r], r]
            args[i] = [] if i < 3 else None
            with self.subTest(key=key):
                result = readiness(r, *args)
                self.assertFalse(result['ready'])
                self.assertEqual(result['missing'], [key])
                self.assertFalse(result['authority_changed'])

    def test_bad_revision(self):
        with self.assertRaises(ValueError):
            readiness('main', [], [], [], None)

    def test_scope(self):
        r = 'a'*40
        self.assertEqual(readiness(r, [], [], [], None)['scope'], 'exact-revision-python')
