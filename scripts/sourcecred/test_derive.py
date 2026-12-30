#!/usr/bin/env python3
"""NPG-11: the collective scorer reads public BARs only (Wendell, 2026-12-18).

Runs derive.py on a copy of fixtures/ (public, campaign and private BARs, and one record with no visibility) and checks
that only the public ones are scored, and that no campaign, private or unmarked record id is written anywhere in the
outputs. Run: python3 scripts/sourcecred/test_derive.py (exits 0 when every check holds).
"""
import json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
PUBLIC = {'public-parent-bar', 'public-owner-qualification', 'public-mixed-owner-qualification'}
HIDDEN = {f'{t}-{k}' for t in ('campaign', 'private', 'none') for k in ('parent-bar', 'owner-qualification')}


def run_scorer():
    work = Path(tempfile.mkdtemp(prefix='derive-test-'))
    shutil.copy(HERE / 'derive.py', work / 'derive.py')
    shutil.copytree(HERE / 'fixtures' / 'inputs', work / 'inputs')
    shutil.copytree(HERE / 'fixtures' / 'contracts', work / 'contracts')
    done = subprocess.run([sys.executable, '-I', str(work / 'derive.py')], cwd=work, capture_output=True, text=True, timeout=60)
    if done.returncode != 0:
        raise AssertionError('derive.py failed:\n' + done.stderr)
    out = {p.stem: json.loads(p.read_text()) for p in (work / 'data').glob('*.json')}
    texts = {p.name: p.read_text() for p in (work / 'data').glob('*.json')}
    shutil.rmtree(work)
    return json.loads(done.stdout.strip().splitlines()[-1]), out, texts


class PublicOnly(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.summary, cls.out, cls.texts = run_scorer()

    def test_only_public_records_become_artifacts(self):
        record_artifacts = {k for k, a in self.out['artifacts'].items() if a.get('record')}
        self.assertEqual(record_artifacts, PUBLIC)

    def test_only_public_qualifications_become_outcomes(self):
        sources = {o['source'] for o in self.out['outcomes'] if o['source'].startswith('records/')}
        self.assertEqual(sources, {'records/public-owner-qualification', 'records/public-mixed-owner-qualification'})

    def test_public_pass_is_scored_as_realized(self):
        ev = next(o for o in self.out['outcomes'] if o['source'] == 'records/public-owner-qualification')
        self.assertEqual((ev['result'], ev['class'], ev['subject']), ('PASS', 'realized', 'public-parent-bar'))

    def test_no_hidden_id_reaches_any_output(self):
        for name, text in self.texts.items():
            for rid in HIDDEN:
                self.assertNotIn(rid, text, f'{rid} appears in data/{name}')

    def test_public_citations_are_still_recorded(self):
        # A prose citation of a public record is kept (and never propagated), as before; hidden ones are dropped.
        cited = {(r['src'], r['dst']) for r in self.out['rejected'] if r['type'] == 'cited'}
        self.assertEqual(cited, {('public-mixed-owner-qualification', 'public-owner-qualification')})


if __name__ == '__main__':
    sys.exit(0 if unittest.main(exit=False, verbosity=2).result.wasSuccessful() else 1)
