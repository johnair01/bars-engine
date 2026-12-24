#!/usr/bin/env python3
"""The ship queue (Wendell, 2026-12-24: "We'll start at five and ship when 5 PRs are ready and mergable and pass an
alignment check"). Lists the open `ship-next` pull requests, says which count, and why the others do not. Writes nothing.

A pull request counts when it is not a draft, GitHub calls it clean, and its description names a board ticket whose
contract has a goal. The six-face read of the batch (row ship-align-1, answer B) happens after this script says full.

    python3 scripts/ship-queue.py          # needs `gh`, and COUNCIL_MENU_TOKEN or a proxy that adds it
"""
import json
import os
import re
import subprocess
import urllib.request

THRESHOLD = 5
REPO = 'johnair01/bars-engine'
BOARD = 'https://bars-engine.vercel.app/api/mcp'
TICKET = re.compile(r'\bcm[a-z0-9]{23}\b')


def gh(path):
    return json.loads(subprocess.check_output(['gh', 'api', path]))


def ticket_goal(ticket_id):
    body = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': 'read_ticket', 'arguments': {'id': ticket_id}}}
    req = urllib.request.Request(BOARD, json.dumps(body).encode(), {
        'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer ' + os.environ.get('COUNCIL_MENU_TOKEN', 'x'),
    })
    text = urllib.request.urlopen(req, timeout=30).read().decode()
    if text.startswith(('event:', 'data:')):
        text = next(line[5:] for line in text.splitlines() if line.startswith('data:'))
    result = json.loads(text)['result']
    if result.get('isError'):
        return None
    answer = json.loads(result['content'][0]['text'])
    return (answer.get('contract') or {}).get('goal')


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


def main():
    numbers = [i['number'] for i in gh(f'repos/{REPO}/issues?labels=ship-next&state=open&per_page=100') if 'pull_request' in i]
    counted = []
    for n in sorted(numbers):
        pull = gh(f'repos/{REPO}/pulls/{n}')
        why = blocker(pull, ticket_goal)
        print(f"#{n} {'counts' if why is None else why}: {pull['title'][:70]}")
        if why is None:
            counted.append(n)
    full = len(counted) >= THRESHOLD
    print(f"\n{len(counted)} of {THRESHOLD}. " + ('FULL: convene the six faces on the batch, then raise the ship ticket.' if full else 'Not full: nothing ships.'))


if __name__ == '__main__':
    main()
