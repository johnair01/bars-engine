#!/usr/bin/env python3
"""The ship queue (Wendell, 2026-12-24: "We'll start at five and ship when 5 PRs are ready and mergable and pass an
alignment check"). Lists the open `ship-next` pull requests, says which count, and why the others do not.

The queue is DUE when five count, or when one that counts has carried the label for 48 hours, so finished work does not
wait for four more. A due queue gets one numbered ticket, `Read ship batch <n>`, and the chat that claims it runs the
six-face read. The next number opens only when that ticket closes, which is when the batch has shipped or he said not yet,
so a sixth arrival or a second run files nothing new. A pull request that has not counted for 48 hours is dead weight:
with `--apply` it gets a fix ticket and loses the label.

When the board or GitHub cannot be read the count is UNKNOWN: nothing is written and the exit status is 1, so a blind
count never passes for an empty queue (2026-12-25: it printed "0 of 5. Not due" and passed).

A pull request counts when it is not a draft, GitHub calls it clean, and its description names a board ticket whose
contract has a goal. The six-face read of the batch (row ship-align-1, answer B) happens after this script says full.

    python3 scripts/ship-queue.py             # counts, writes nothing
    python3 scripts/ship-queue.py --join      # for the chat that labelled a pull request: files the batch ticket when due
    python3 scripts/ship-queue.py --apply     # the hourly run: the same, and clears dead entries

Needs `gh`. The board is read with the GitHub job's own sign-in, COUNCIL_MENU_TOKEN, or a proxy that adds it. A chat that
has none of them asks GitHub to run the same count (steward-queue.yml on main) and prints that run's answer, which takes
about a minute (record weed-ship-queue-count-needs-a-key-20270101-001).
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
BATCH_RULING = ('Wendell, 2026-12-25: "Make a ticket to lake side that the 6 game masters are called when the queue hits 5"')
# Batches 1 and 2 shipped on 2026-12-25 before batches had tickets; their board rows hold his answers.
FIRST_BATCH = 3
BATCH_TITLE = re.compile(r'^Read ship batch (\d+)$')
REPO = 'johnair01/bars-engine'
BOARD = 'https://bars-engine.vercel.app/api/mcp'
CI_BOARD = BOARD + '/ci-ship-queue'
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


BEGIN, END = '[ship-queue answer]', '[end of ship-queue answer]'
WORKFLOW = f'repos/{REPO}/actions/workflows/steward-queue.yml'


def answer_in(log):
    """The lines this script printed in a GitHub job's log, timestamps off, or None."""
    lines = [re.sub(r'^\S+Z ', '', line) for line in log.splitlines()]
    return '\n'.join(lines[lines.index(BEGIN) + 1:lines.index(END)]) if BEGIN in lines and END in lines else None


def ask_github(mode, read=None, start=None, log=None, sleep=time.sleep, tries=40):
    """Have GitHub run this count with its own sign-in. Answers (what it printed, whether it counted), or raises."""
    read = read or gh
    start = start or (lambda: subprocess.run(['gh', 'api', '-X', 'POST', f'{WORKFLOW}/dispatches', '-f', 'ref=main',
                                             '-f', f"inputs[mode]={'apply' if mode else 'count'}"], check=True, stdout=subprocess.DEVNULL))
    log = log or (lambda job: subprocess.check_output(['gh', 'api', f'repos/{REPO}/actions/jobs/{job}/logs'], text=True))
    runs = lambda: read(f'{WORKFLOW}/runs?event=workflow_dispatch&per_page=10')['workflow_runs']
    seen = max([r['id'] for r in runs()], default=0)
    start()
    for _ in range(tries):
        sleep(6)
        # The newest run answers: a run that a later one replaced is cancelled, and the later one counts the same queue.
        new = [r for r in runs() if r['id'] > seen and r['conclusion'] != 'cancelled']
        if not new or max(new, key=lambda r: r['id'])['status'] != 'completed':
            continue
        job = next(j for j in read(f"repos/{REPO}/actions/runs/{max(r['id'] for r in new)}/jobs")['jobs'] if j['name'] == 'ship-queue')
        said = answer_in(log(job['id']))
        if said is None:
            raise Refused(f"GitHub's ship-queue job ended {job['conclusion']} with no count in its log")
        return said, job['conclusion'] == 'success'
    raise Refused('GitHub did not finish the count in four minutes')


class Refused(Exception):
    """The board answered, and the answer was no."""


def sign_in():
    """(where the board is, the key to send). In the hourly GitHub job GitHub signs the run itself, so no secret is copied
    there; elsewhere the council token or the session's proxy does it."""
    token, url, bearer = (os.environ.get(k) for k in ('COUNCIL_MENU_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN'))
    if token or not (url and bearer):
        return BOARD, token or 'x'
    req = urllib.request.Request(f'{url}&audience={CI_BOARD}', headers={'Authorization': 'Bearer ' + bearer})
    return CI_BOARD, json.loads(fetch(req))['value']


def board(tool, arguments):
    body = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': tool, 'arguments': arguments}}
    url, key = sign_in()
    req = urllib.request.Request(url, json.dumps(body).encode(), {
        'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer ' + key,
    })
    text = fetch(req)
    if text.startswith(('event:', 'data:')):
        text = next(line[5:] for line in text.splitlines() if line.startswith('data:'))
    result = json.loads(text)['result']
    if result.get('isError'):
        raise Refused(result['content'][0]['text'])
    return json.loads(result['content'][0]['text'])


def ticket_goal(ticket_id):
    try:
        answer = board('read_ticket', {'id': ticket_id})
    except Refused:
        return None  # the id in the description is not a ticket
    return (answer.get('contract') or {}).get('goal')


def goal_coverage(counted, pulls, goal_of):
    """Count each resolved ticket goal once per PR, even if its id occurs repeatedly in the description."""
    coverage = {}
    for number in counted:
        goals = {goal_of(t) for t in TICKET.findall(pulls[number].get('body') or '')}
        for goal in goals - {None, ''}:
            coverage.setdefault(goal, []).append(number)
    return coverage


def primary_goal(coverage):
    """A batch serves several goals; its primary is the uniquely most represented one, never a retired constant."""
    ranked = sorted(coverage, key=lambda g: (-len(coverage[g]), g))
    if not ranked or (len(ranked) > 1 and len(coverage[ranked[0]]) == len(coverage[ranked[1]])):
        raise Refused(f'No unique primary LensGoal among the counted PRs: {coverage}. Keep the batch open for a goal ruling.')
    return ranked[0]


def blockers(pull, goal_of):
    """Every reason this pull request does not count, so fixing one never uncovers the next (#1732, 2027-01-01)."""
    why = []
    if pull['draft']:
        why.append('draft')
    tickets = TICKET.findall(pull.get('body') or '')
    if not tickets:
        why.append('names no ticket')
    elif not any(goal_of(t) for t in tickets):
        why.append('its ticket serves no goal')
    # Last, because judge() reads the end of the line to tell a pull request that waits on GitHub from a dead one.
    if pull['mergeable_state'] != 'clean':
        why.append(f"not mergeable ({pull['mergeable_state']})")
    return why


def blocker(pull, goal_of):
    """Why this pull request does not count, or None when it does."""
    return '; '.join(blockers(pull, goal_of)) or None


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


def verdict(entries, reachable):
    """`unknown`, `full` or `under`. Unknown when the board was not read, or when GitHub is still working out enough
    pull requests to change the answer."""
    counted, _, due = judge(entries)
    if not reachable:
        return 'unknown'
    if due:
        return 'full'
    pending = [n for n, why, _ in entries if why == 'not mergeable (unknown)']
    return 'unknown' if pending and len(counted) + len(pending) >= THRESHOLD else 'under'


def ticket(title, brief, done, ruling, goal, post=None):
    """File one ticket. One ruling, source and title make one ticket, so a repeat is the board saying it already has it.
    Any other refusal is raised, so nothing is done on the strength of a ticket that was not stored."""
    try:
        (post or board)('post_ticket', {'title': title, 'brief': brief, 'done': done, 'repo': REPO, 'ruling': ruling, 'goal': goal,
                                        'source': 'scripts/ship-queue.py', 'by': 'ship-queue'})
    except Refused as error:
        if not str(error).startswith('duplicate'):
            raise


def batch_tickets(call=None):
    """Every batch ticket as {number: ticket}."""
    found, cursor = {}, None
    while True:
        page = (call or board)('list_tickets', {'query': 'Read ship batch', 'limit': 100, **({'cursor': cursor} if cursor else {})})
        for t in page['tickets']:
            match = BATCH_TITLE.match(t['title'])
            if match:
                found[int(match[1])] = t
        cursor = page.get('next')
        if not cursor:
            return found


def standing(tickets):
    """The open batch as (number, ticket), or the next free number with None."""
    waiting = [n for n, t in tickets.items() if t['state'] not in ('done', 'failed')]
    if waiting:
        return min(waiting), tickets[min(waiting)]
    return max([FIRST_BATCH - 1, *tickets]) + 1, None


def batch_brief(n, counted, coverage, primary):
    listed = ' '.join(f'#{c}' for c in counted)
    represented = '; '.join(f'{goal}: {" ".join(f"#{n}" for n in numbers)}' for goal, numbers in sorted(coverage.items()))
    return (f'The ship queue is full. When filed it held {listed}; run `python3 scripts/ship-queue.py` as you start and read the '
            'pull requests and commits it prints. That list is the batch: a later arrival waits for the next one.\n\n'
            f'Primary goal {primary} is served by {len(coverage[primary])} of {len(counted)} counted PRs. '
            f'All represented goals (one PR counted once per goal): {represented}. This is a primary carrier until the plural-goal ticket lands.\n\n'
            f'If the board already holds his answer to ship-batch-{n}, do not read again: ship or close as he said.\n\n'
            f'1. Convene the six faces on the batch (board ship-align-1, answer B). Store the pass as records/ship-batch-read-{n} '
            'with `batch`, the printed list.\n'
            f'2. Post the ship question as row ship-batch-{n} with the same `batch` and `carrier`, this ticket\'s id: his answer '
            'wakes this ticket and files no other. The board refuses the row without the read or the carrier.\n'
            f'3. Release this ticket, then hold it: steer_ticket with lane "hold" and waitsOn ["row:ship-batch-{n}"]. A release alone leaves it '
            'ready, and another chat would read the batch again. Do not merge and do not close it: the next batch opens when it closes.')


def hand_over(counted, call=None, coverage=None):
    """Make sure the due batch has its one ticket, and say what this chat does next."""
    call = call or board
    n, open_ticket = standing(batch_tickets(call))
    if not open_ticket:
        primary = primary_goal(coverage or {})
        ticket(f'Read ship batch {n}', batch_brief(n, counted, coverage, primary),
               f'Batch {n} has shipped, or he said not yet and what he held back lost its ship-next label.', BATCH_RULING, primary, call)
        # Read back: when two runs file at once, both find the one ticket the board kept.
        open_ticket = batch_tickets(call).get(n)
        if not open_ticket:
            raise Refused(f'ticket "Read ship batch {n}" was filed but does not read back')
    if open_ticket['state'] == 'ready':
        return (f'Batch {n} needs its six-face read. Claim it now: work_begin with ticketId {open_ticket["id"]}, then follow its brief '
                '(docs/LOCAL_FIRST_TESTING.md section 7). If the claim is refused, another chat has it: stop.')
    if open_ticket['state'] == 'claimed':
        return f'Batch {n} is being read by {open_ticket.get("claimedBy") or "another chat"} (ticket {open_ticket["id"]}). Stop here.'
    return f'Batch {n} is on hold, waiting on his answer or a fix (ticket {open_ticket["id"]}). Stop here; new arrivals wait for the next batch.'


def read_pull(n):
    """GitHub works out mergeability after the first ask, so `unknown` is asked again."""
    for pause in (3, 6, None):
        pull = gh(f'repos/{REPO}/pulls/{n}')
        if pull['mergeable_state'] != 'unknown' or pause is None:
            return pull
        time.sleep(pause)


def main(mode):
    now = datetime.now(timezone.utc)
    numbers = [i['number'] for i in gh(f'repos/{REPO}/issues?labels=ship-next&state=open&per_page=100') if 'pull_request' in i]
    entries, pulls, reachable, goals, no_key = [], {}, True, {}, False
    def goal_of(ticket_id):
        if ticket_id not in goals:
            goals[ticket_id] = ticket_goal(ticket_id)
        return goals[ticket_id]
    for n in sorted(numbers):
        pull = read_pull(n)
        try:
            why = blocker(pull, goal_of)
        except (OSError, KeyError, ValueError) as error:
            why, reachable = f'board unreachable ({type(error).__name__})', False
            no_key = no_key or (isinstance(error, urllib.error.HTTPError) and error.code == 401)
        entries.append((n, why, labelled_hours(n, now)))
        pulls[n] = pull
        print(f"#{n} {'counts' if why is None else why}: {pull['title'][:70]}")
    counted, dead, _ = judge(entries)
    state = verdict(entries, reachable)
    if no_key and not os.environ.get('GITHUB_ACTIONS'):
        print('\nThis chat holds no council key, so GitHub is counting instead. About a minute.')
        try:
            said, counted_there = ask_github(mode)
        except (Refused, OSError, subprocess.CalledProcessError, KeyError, ValueError, StopIteration) as error:
            print(f'GitHub did not count it either: {error}. Ask the whats_next tool, which gives the count to any signed-in chat.')
        else:
            print(said)
            return 0 if counted_there else 1
    if state == 'unknown':
        print('\nUNKNOWN: the queue could not be counted, so nothing was written.')
        print('::error::The ship queue count is unknown. Challenged means Vercel blocked the call; HTTPError usually means '
              'the board refused the sign-in; "not mergeable (unknown)" means GitHub is still working it out.')
        return 1
    print(f"\n{len(counted)} of {THRESHOLD}. " + ('FULL: the six faces read this batch.' if state == 'full' else 'Under: nothing ships. Stop here.'))
    if state == 'full':
        print('batch: ' + json.dumps([f"{n}@{pulls[n]['head']['sha']}" for n in counted]))
        print(hand_over(counted, coverage=goal_coverage(counted, pulls, goal_of)) if mode
              else 'Run it with --join to file the batch ticket and see who reads it.')
    if mode == '--apply':
        for n, why in dead:
            represented = goal_coverage([n], pulls, goal_of)
            try:
                goal = primary_goal(represented)
            except Refused as error:
                # A PR with no ticket cannot yield a goal. Keep its label and name the unresolved repair;
                # it must not suppress a legitimate batch ticket that was just filed.
                print(f'::warning::#{n} stays labelled: {error}')
                continue
            ticket(f'Fix or close #{n} so it can ship', f"#{n} ({pulls[n]['title']}) has not counted in the ship queue for {MAX_WAIT_HOURS} hours: {why}. "
                   'Fix it and label it ship-next again, or close it with the reason.', f'#{n} counts in scripts/ship-queue.py, or is closed.', RULING, goal)
            subprocess.run(['gh', 'api', '-X', 'DELETE', f'repos/{REPO}/issues/{n}/labels/ship-next'], check=True, stdout=subprocess.DEVNULL)
            print(f'#{n} label removed, fix ticket posted')
    return 0


if __name__ == '__main__':
    args = sys.argv[1:]
    if args not in ([], ['--join'], ['--apply']):
        sys.exit('usage: python3 scripts/ship-queue.py [--join | --apply]')
    print(BEGIN, flush=True)
    code = 1
    try:
        code = main(args[0] if args else '')
    finally:
        print(END, flush=True)
    sys.exit(code)
