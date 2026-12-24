"""python3 scripts/test_ship_queue.py"""
import importlib.util
import io
import pathlib
import unittest
import urllib.error

spec = importlib.util.spec_from_file_location('q', pathlib.Path(__file__).with_name('ship-queue.py'))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)


def refusal(code, body=b'{}'):
    return urllib.error.HTTPError('u', code, 'no', {}, io.BytesIO(body))


def opener_of(*answers):
    left = list(answers)

    def opener(req, timeout):
        answer = left.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(answer)
    return opener


CHALLENGE = b'{"error":{"code":"challenge"}}'


class Fetch(unittest.TestCase):
    def test_a_challenge_is_retried(self):
        waits = []
        text = q.fetch(None, opener_of(refusal(403, CHALLENGE), b'ok'), waits.append)
        self.assertEqual((text, waits), ('ok', [5]))

    def test_a_lasting_challenge_is_named(self):
        with self.assertRaises(q.Challenged):
            q.fetch(None, opener_of(*[refusal(403, CHALLENGE) for _ in range(4)]), lambda _: None)

    def test_a_plain_refusal_is_not_retried(self):
        waits = []
        with self.assertRaises(urllib.error.HTTPError):
            q.fetch(None, opener_of(refusal(403)), waits.append)
        self.assertEqual(waits, [])


class Queue(unittest.TestCase):
    def test_five_is_due_and_four_fresh_are_not(self):
        self.assertFalse(q.judge([(n, None, 1) for n in range(4)])[2])
        self.assertTrue(q.judge([(n, None, 1) for n in range(5)])[2])

    def test_one_that_waited_48_hours_is_due(self):
        self.assertTrue(q.judge([(1, None, 48)])[2])

    def test_only_old_faults_are_dead(self):
        _, dead, due = q.judge([(1, 'draft', 49), (2, 'draft', 2), (3, 'not mergeable (unknown)', 99)])
        self.assertEqual(dead, [(1, 'draft')])
        self.assertFalse(due)


if __name__ == '__main__':
    unittest.main()
