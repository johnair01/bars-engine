import hashlib
import tempfile
import unittest
import zipfile
from pathlib import Path

from verify_wheelhouse import verify


def make_wheel(root, name, version, requires=None):
    dist = name.replace('-', '_')
    filename = f'{dist}-{version}-py3-none-any.whl'
    info = f'{dist}-{version}.dist-info'
    metadata = f'Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n'
    if requires:
        metadata += f'Requires-Dist: {requires}\n'
    with zipfile.ZipFile(root / filename, 'w') as out:
        out.writestr(info + '/METADATA', metadata + '\n')
        out.writestr(info + '/WHEEL', 'Wheel-Version: 1.0\nGenerator: fixture\nRoot-Is-Purelib: true\nTag: py3-none-any\n')
        out.writestr(info + '/RECORD', '')
    return {'name': name, 'version': version, 'wheel': filename,
            'sha256': hashlib.sha256((root / filename).read_bytes()).hexdigest()}


class WheelhouseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_complete_real_offline_resolution(self):
        a = make_wheel(self.root, 'fixture-a', '1.0', 'fixture-b==2.0')
        b = make_wheel(self.root, 'fixture-b', '2.0')
        r = verify({'packages': [a, b]}, self.root)
        self.assertEqual(r['status'], 'verified-local-candidate')
        self.assertEqual(r['packages'], {'fixture-a': '1.0', 'fixture-b': '2.0'})
        self.assertFalse(r['authorityGranted'])
        self.assertFalse(r['runtimeQualified'])

    def test_missing_transitive_dependency_refused(self):
        a = make_wheel(self.root, 'fixture-a', '1.0', 'fixture-b==2.0')
        self.assertEqual(verify({'packages': [a]}, self.root)['reason'], 'offline-resolution-failed')

    def test_direct_url_dependency_refused(self):
        a = make_wheel(self.root, 'fixture-a', '1.0', 'fixture-b @ https://example.invalid/b.whl')
        with self.assertRaisesRegex(ValueError, 'direct dependency'):
            verify({'packages': [a]}, self.root)

    def test_incompatible_wheel_tag_refused(self):
        a = make_wheel(self.root, 'fixture-a', '1.0')
        new_name = a['wheel'].replace('py3-none-any', 'cp39-cp39-win_amd64')
        (self.root / a['wheel']).rename(self.root / new_name)
        a['wheel'] = new_name
        self.assertEqual(verify({'packages': [a]}, self.root)['reason'], 'offline-resolution-failed')

    def test_changed_bytes_refused_before_resolution(self):
        a = make_wheel(self.root, 'fixture-a', '1.0')
        (self.root / a['wheel']).write_bytes(b'tampered')
        with self.assertRaisesRegex(ValueError, 'integrity'):
            verify({'packages': [a]}, self.root)

    def test_duplicate_and_path_escape_refused(self):
        a = make_wheel(self.root, 'fixture-a', '1.0')
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            verify({'packages': [a, a]}, self.root)
        a['wheel'] = '../escape.whl'
        with self.assertRaisesRegex(ValueError, 'wheel identity'):
            verify({'packages': [a]}, self.root)
