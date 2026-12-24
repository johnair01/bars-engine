"""python3 scripts/test_ship_queue.py"""
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('q', pathlib.Path(__file__).with_name('ship-queue.py'))
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)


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
