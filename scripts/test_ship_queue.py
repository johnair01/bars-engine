"""python3 scripts/test_ship_queue.py"""
import contextlib
import importlib.util
import io
import pathlib
import unittest
from unittest import mock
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

    def test_every_reason_is_named_at_once(self):
        # 1732 was told only that its checks were running, and its missing ticket came out after they passed.
        pull = {'draft': True, 'mergeable_state': 'unstable', 'body': 'No id here'}
        self.assertEqual(q.blocker(pull, lambda t: 'g'), 'draft; names no ticket; not mergeable (unstable)')
        self.assertIsNone(q.blocker({'draft': False, 'mergeable_state': 'clean', 'body': ticket_id(1)}, lambda t: 'g'))

    def test_one_still_waiting_on_github_is_not_dead_whatever_else_it_lacks(self):
        pull = {'draft': False, 'mergeable_state': 'blocked', 'body': ''}
        self.assertEqual(q.judge([(1, q.blocker(pull, lambda t: 'g'), 99)])[1], [])


class Board:
    """A board that keeps tickets as the real one does: one ruling, source and title make one ticket."""

    def __init__(self, goals=None):
        self.tickets, self.keys, self.refuse = [], {}, None
        self.goals = goals or {}

    def __call__(self, tool, args):
        if tool == 'list_tickets':
            return {'tickets': [dict(t) for t in self.tickets if 'read ship batch' in t['title'].lower()], 'next': None}
        if tool == 'read_ticket':
            return {'contract': {'goal': self.goals.get(args['id'], 'goal-current')}}
        assert tool == 'post_ticket', tool
        if self.refuse:
            raise q.Refused(self.refuse)
        if not args.get('goal'):
            raise q.Refused('post_ticket needs goal')
        key = (args['ruling'], args['source'], args['title'])
        if key in self.keys:
            raise q.Refused(f'duplicate: already made ticket {self.keys[key]}')
        self.keys[key] = f't{len(self.tickets) + 1}'
        self.tickets.append({'id': self.keys[key], 'title': args['title'], 'state': 'ready', 'claimedBy': None, 'brief': args['brief']})


def ticket_id(n):
    return f'cm{n:023d}'


def run(mode, board, numbers=range(1, 6), hours=1, state='clean', bodies=None):
    """main() over a made-up queue. Answers (exit status, what it printed, labels it removed)."""
    def gh(path):
        if '/issues?' in path:
            return [{'number': n, 'pull_request': {}} for n in numbers]
        n = int(path.rsplit('/', 1)[1])
        return {'number': n, 'title': f'PR {n}', 'draft': False, 'mergeable_state': state,
                'body': (bodies or {}).get(n, ticket_id(n)), 'head': {'sha': f'{n:040x}'}}
    out, removed = io.StringIO(), []
    with mock.patch.multiple(q, gh=gh, board=board, labelled_hours=lambda n, now: hours), mock.patch.object(q.time, 'sleep'), \
            mock.patch.object(q.subprocess, 'run', lambda cmd, **_: removed.append(cmd[-1])), contextlib.redirect_stdout(out):
        code = q.main(mode)
    return code, out.getvalue(), removed


class Batch(unittest.TestCase):
    def test_no_board_token_is_unknown_and_fails(self):
        def closed(tool, args):
            raise refusal(401)
        for mode in ('', '--join', '--apply'):
            code, text, removed = run(mode, closed, hours=99)
            self.assertEqual((code, removed), (1, []))
            self.assertIn('UNKNOWN', text)
            self.assertNotIn('of 5', text)

    def test_github_still_deciding_is_unknown_and_fails(self):
        self.assertEqual(run('--join', Board(), state='unknown')[0], 1)

    def test_an_empty_queue_is_under(self):
        code, text, _ = run('--join', Board(), numbers=[])
        self.assertEqual(code, 0)
        self.assertIn('0 of 5. Under', text)

    def test_five_file_one_ticket_and_tell_the_chat_to_claim_it(self):
        board = Board()
        code, text, _ = run('--join', board)
        self.assertEqual((code, [t['title'] for t in board.tickets]), (0, ['Read ship batch 3']))
        self.assertIn('work_begin with ticketId t1', text)
        self.assertIn('`carrier`', board.tickets[0]['brief'])
        self.assertIn('Primary goal goal-current is served by 5 of 5', board.tickets[0]['brief'])
        self.assertIn('lane "hold" and waitsOn ["row:ship-batch-3"]', board.tickets[0]['brief'])
        self.assertIn(f'"1@{1:040x}"', text)

    def test_a_sixth_arrival_and_a_second_run_file_nothing_more(self):
        board = Board()
        run('--join', board)
        run('--join', board, numbers=range(1, 7))
        run('--apply', board, numbers=range(1, 7))
        self.assertEqual(len(board.tickets), 1)

    def test_two_runs_at_once_keep_one_ticket(self):
        board, late = Board(), []

        def racing(tool, args):
            if tool == 'list_tickets' and not late:
                late.append(1)
                before = board(tool, args)
                q.hand_over([1, 2, 3, 4, 5], board, {'goal-current': [1, 2, 3, 4, 5]})  # another run files first
                return before
            return board(tool, args)
        self.assertIn('ticketId t1', q.hand_over([1, 2, 3, 4, 5], racing, {'goal-current': [1, 2, 3, 4, 5]}))
        self.assertEqual(len(board.tickets), 1)

    def test_primary_goal_comes_from_counted_prs_and_keeps_other_goals_visible(self):
        board = Board({ticket_id(n): 'npc-goal' if n in (1, 3, 5) else 'other-goal' for n in range(1, 6)})
        code, _, _ = run('--apply', board, bodies={1: ticket_id(1) + ' ' + ticket_id(1)})
        self.assertEqual(code, 0)
        self.assertEqual(len(board.tickets), 1)
        self.assertIn('Primary goal npc-goal is served by 3 of 5', board.tickets[0]['brief'])
        self.assertIn('other-goal: #2 #4', board.tickets[0]['brief'])

    def test_tied_goals_refuse_without_filing_a_batch(self):
        board = Board({ticket_id(n): ('a' if n in (1, 2) else 'b' if n in (3, 4) else 'c') for n in range(1, 6)})
        with self.assertRaisesRegex(q.Refused, 'No unique primary LensGoal'):
            run('--join', board)
        self.assertEqual(board.tickets, [])

    def test_old_unattributed_pr_stays_labelled_without_blocking_the_batch(self):
        board = Board()
        code, output, removed = run('--apply', board, numbers=range(1, 7), hours=49, state='clean', bodies={6: ''})
        self.assertEqual(code, 0)
        self.assertEqual(removed, [])
        self.assertIn('#6 stays labelled', output)
        self.assertEqual(len(board.tickets), 1)

    def test_a_claimed_or_waiting_batch_says_stop(self):
        board = Board()
        run('--join', board)
        for state in ('claimed', 'held'):
            board.tickets[0]['state'] = state
            text = run('--join', board)[1]
            self.assertIn('Stop here', text)
            self.assertNotIn('work_begin', text)
        self.assertEqual(len(board.tickets), 1)

    def test_the_next_number_opens_when_the_batch_closes(self):
        board = Board()
        run('--join', board)
        board.tickets[0]['state'] = 'done'
        run('--join', board)
        self.assertEqual([t['title'] for t in board.tickets], ['Read ship batch 3', 'Read ship batch 4'])

    def test_a_plain_run_writes_nothing(self):
        board = Board()
        run('', board)
        self.assertEqual(board.tickets, [])

    def test_only_apply_clears_dead_entries(self):
        board = Board()
        self.assertEqual(run('--join', board, numbers=[1], hours=49, state='dirty')[2], [])
        self.assertEqual(len(run('--apply', board, numbers=[1], hours=49, state='dirty')[2]), 1)

    def test_a_refused_fix_ticket_keeps_the_label(self):
        board = Board()
        board.refuse = 'post_ticket needs goal'
        with self.assertRaises(q.Refused):
            run('--apply', board, numbers=[1], hours=49, state='dirty')


class SignIn(unittest.TestCase):
    def test_the_hourly_job_signs_in_with_github_and_no_secret(self):
        env = {'ACTIONS_ID_TOKEN_REQUEST_URL': 'https://token.example/?x=1', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN': 'runner'}
        with mock.patch.dict(q.os.environ, env, clear=True), mock.patch.object(q, 'fetch', lambda req: '{"value": "signed"}'):
            self.assertEqual(q.sign_in(), (q.CI_BOARD, 'signed'))

    def test_a_chat_keeps_using_the_board(self):
        with mock.patch.dict(q.os.environ, {}, clear=True):
            self.assertEqual(q.sign_in(), (q.BOARD, 'x'))



class GitHubCounts(unittest.TestCase):
    """A chat with no council key gets the count from a GitHub run."""
    LOG = '\n'.join('2027-01-01T20:48:0%d.1Z %s' % (i, line) for i, line in enumerate(
        ['setup', q.BEGIN, '#1 counts: PR 1', '', '1 of 5. Under: nothing ships. Stop here.', q.END, 'cleanup']))

    def ask(self, *answers, log=LOG, conclusion='success', tries=40):
        """ask_github over run lists given in turn; the last one repeats. Counts how often a run was started."""
        left, started = list(answers), []
        def read(path):
            if path.endswith('/jobs'):
                self.asked = int(path.split('/')[-2])
                return {'jobs': [{'name': 'queue', 'id': 1, 'conclusion': 'success'}, {'name': 'ship-queue', 'id': 2, 'conclusion': conclusion}]}
            return {'workflow_runs': left.pop(0) if len(left) > 1 else left[0]}
        return q.ask_github('--join', read, lambda: started.append(1), lambda job: log, lambda _: None, tries), started

    @staticmethod
    def made(run_id, status='completed', conclusion='success'):
        return {'id': run_id, 'status': status, 'conclusion': conclusion}

    def test_it_starts_one_run_waits_for_it_and_answers_its_words(self):
        old = self.made(7)
        (said, good), started = self.ask([old], [old], [self.made(8, 'queued', None), old], [self.made(8), old])
        self.assertEqual((said, good, len(started), self.asked), ('#1 counts: PR 1\n\n1 of 5. Under: nothing ships. Stop here.', True, 1, 8))

    def test_a_run_another_chat_replaced_is_not_the_answer(self):
        self.ask([], [self.made(8, conclusion='cancelled'), self.made(9)])
        self.assertEqual(self.asked, 9)

    def test_an_old_run_never_answers(self):
        with self.assertRaises(q.Refused):
            self.ask([self.made(7)], tries=3)

    def test_a_log_with_no_count_is_refused(self):
        with self.assertRaises(q.Refused):
            self.ask([], [self.made(8)], log='2027-01-01T00:00:00Z boom', conclusion='failure')

    def closed(self, tool, args):
        raise refusal(401)

    def test_main_gives_github_s_answer_and_its_exit(self):
        with mock.patch.dict(q.os.environ, {}, clear=True):
            for counted, code in ((True, 0), (False, 1)):
                with mock.patch.object(q, 'ask_github', lambda mode: ('5 of 5. FULL', counted)):
                    got, text, _ = run('--join', self.closed)
                self.assertEqual(got, code)
                self.assertIn('5 of 5. FULL', text)

    def test_when_github_cannot_count_either_it_is_unknown_and_fails(self):
        def nobody(mode):
            raise q.Refused('no')
        with mock.patch.dict(q.os.environ, {}, clear=True), mock.patch.object(q, 'ask_github', nobody):
            code, text, _ = run('--join', self.closed)
        self.assertEqual(code, 1)
        self.assertIn('whats_next', text)
        self.assertIn('UNKNOWN', text)

    def test_the_github_job_never_asks_itself(self):
        def loop(mode):
            raise AssertionError('asked itself')
        with mock.patch.dict(q.os.environ, {'GITHUB_ACTIONS': 'true'}, clear=True), mock.patch.object(q, 'ask_github', loop):
            self.assertEqual(run('--apply', self.closed)[0], 1)


if __name__ == '__main__':
    unittest.main()
