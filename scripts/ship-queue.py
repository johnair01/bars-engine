#!/usr/bin/env python3
"""The ship queue (Wendell, 2026-12-24: "We'll start at five and ship when 5 PRs are ready and mergable and pass an
alignment check"). Lists the open `ship-next` pull requests, says which count, and why the others do not.

The queue is DUE when five count, or when one that counts has carried the label for 48 hours, so finished work does not
wait for four more. A pull request that has not counted for 48 hours is dead weight: with `--apply` it gets a fix ticket
and loses the label, and a due queue gets a ticket for the six-face read. Without `--apply` nothing is written. When the
board cannot be read, nothing is judged on alignment and nothing is written.

A pull request counts when it is not a draft, GitHub calls it clean, and its description names a board ticket whose
contract has a goal. The six-face read of the batch (row ship-align-1, answer B) happens after this script says full.

    python3 scripts/ship-queue.py [--apply]     # needs `gh`, and COUNCIL_MENU_TOKEN or a proxy that adds it
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

THRESHOLD = 5
MAX_WAIT_HOURS = 48
RULING = 'Wendell, 2026-12-24, on the queue\'s 48-hour limit, dead entries and hourly count: "Yes do that"'
REPO = 'johnair01/bars-engine'
BOARD = 'https://bars-engine.vercel.app/api/mcp'
TICKET = re.compile(r'\bcm[a-z0-9]{23}\b')


RETRY_WAITS = (5, 20, 60)


class Challenged(OSError):
    """Vercel answered with a bot challenge instead of the board."""


def challenged(error, body):
    return error.code == 403 and (error.headers.get('x-vercel-mitigated') == 'challenge' or b'"challenge"' in body)


def fetch(req, opener=urllib.request.urlopen, sleep=time.sleep):
    """The answer's text. A Vercel challenge or a 5xx is waited out and tried again; anything else is raised."""
    for wait in (*RETRY_WAITS, None):
        try:
            return opener(req, timeout=30).read().decode()
        except urllib.error.HTTPError as error:
            was_challenge = challenged(error, error.read())
            if not was_challenge and error.code < 500:
                raise
            if wait is None:
                if was_challenge:
                    raise Challenged("Vercel's bot challenge blocked the board") from error
                raise
            sleep(wait)


def gh(path):
    return json.loads(subprocess.check_output(['gh', 'api', path]))


def board(tool, arguments):
    body = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': tool, 'arguments': arguments}}
    req = urllib.request.Request(BOARD, json.dumps(body).encode(), {
        'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer ' + (os.environ.get('COUNCIL_MENU_TOKEN') or 'x'),
    })
    text = fetch(req)
    if text.startswith(('event:', 'data:')):
        text = next(line[5:] for line in text.splitlines() if line.startswith('data:'))
    result = json.loads(text)['result']
    if result.get('isError'):
        return None
    return json.loads(result['content'][0]['text'])


def ticket_goal(ticket_id):
    answer = board('read_ticket', {'id': ticket_id})
    return ((answer or {}).get('contract') or {}).get('goal')


def blocker(pull, goal_of):
    """Why this pull request does not count, or None when it does."""
    if pull['draft']:
        return 'draft'
    if pull['mergeable_state'] != 'clean':
        return f"not mergeable ({pull['mergeable_state']})"
    tickets = TICKET.findall(pull.get('body') or '')
    if not tickets:
        return 'names no ticket'
    if not any(goal_of(t) for t in tickets):
        return 'its ticket serves no goal'
    return None


def labelled_hours(number, now):
    """Hours since `ship-next` was last put on the pull request."""
    events = gh(f'repos/{REPO}/issues/{number}/events?per_page=100')
    at = [e['created_at'] for e in events if e['event'] == 'labeled' and e['label']['name'] == 'ship-next']
    return (now - datetime.fromisoformat(max(at).replace('Z', '+00:00'))).total_seconds() / 3600 if at else 0


def judge(entries):
    """From (number, why-it-does-not-count, hours labelled): the batch, the dead entries, and whether the queue is due."""
    counted = [n for n, why, _ in entries if why is None]
    due = len(counted) >= THRESHOLD or any(why is None and hours >= MAX_WAIT_HOURS for _, why, hours in entries)
    # `unknown` is GitHub still computing; `behind` and `blocked` are waits, not faults.
    waits = ('(unknown)', '(behind)', '(blocked)')
    dead = [(n, why) for n, why, hours in entries if why and hours >= MAX_WAIT_HOURS and not why.endswith(waits)]
    return counted, dead, due


def ticket(title, brief, done):
    """A repeat of ruling, source and title is refused by the board, so an hourly run posts each ticket once."""
    board('post_ticket', {'title': title, 'brief': brief, 'done': done, 'repo': REPO, 'ruling': RULING,
                          'source': 'scripts/ship-queue.py', 'by': 'ship-queue'})


def main(apply):
    now = datetime.now(timezone.utc)
    numbers = [i['number'] for i in gh(f'repos/{REPO}/issues?labels=ship-next&state=open&per_page=100') if 'pull_request' in i]
    entries, titles, reachable = [], {}, True
    for n in sorted(numbers):
        pull = gh(f'repos/{REPO}/pulls/{n}')
        try:
            why = blocker(pull, ticket_goal)
        except (OSError, KeyError, ValueError) as error:
            why, reachable = f'board unreachable ({type(error).__name__})', False
        entries.append((n, why, labelled_hours(n, now)))
        titles[n] = pull['title']
        print(f"#{n} {'counts' if why is None else why}: {pull['title'][:70]}")
    counted, dead, due = judge(entries)
    print(f"\n{len(counted)} of {THRESHOLD}. " + ('DUE: the six faces read the batch, then the ship ticket goes to him.' if due else 'Not due: nothing ships.'))
    if not reachable:
        print('::warning::The board could not be read, so nothing was written. '
              'Challenged means Vercel blocked the call; HTTPError usually means COUNCIL_MENU_TOKEN is missing.')
        return
    if not apply:
        return
    for n, why in dead:
        ticket(f'Fix or close #{n} so it can ship', f'#{n} ({titles[n]}) has not counted in the ship queue for {MAX_WAIT_HOURS} hours: {why}. '
               'Fix it and label it ship-next again, or close it with the reason.', f'#{n} counts in scripts/ship-queue.py, or is closed.')
        subprocess.run(['gh', 'api', '-X', 'DELETE', f'repos/{REPO}/issues/{n}/labels/ship-next'], check=True, stdout=subprocess.DEVNULL)
        print(f'#{n} label removed, fix ticket posted')
    if due:
        batch = ' '.join(f'#{n}' for n in counted)
        ticket(f'Read the ship batch: {batch}', 'Convene the six faces on these pull requests for alignment (board row ship-align-1, answer B), '
               'then raise the ship ticket for Wendell. Do not merge.', 'A ship question for this batch is on the board and drawn in chat.')


if __name__ == '__main__':
    main('--apply' in sys.argv[1:])
