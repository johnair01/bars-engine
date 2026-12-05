"""Fixed semantic qualification predicate for the first Foreman quest.
No ticket-supplied commands or callbacks. No grant or activation authority.
"""
import hashlib
import re
from foreman_broker import verified_terminal

MODULES = ('test_foreman','test_foreman_broker','test_foreman_state','test_foreman_quest')
ARGV = ['python3','-B','-m','unittest','-v',*MODULES]
IMAGE = 'docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'

def accept_suite(request, receipt, expected_count):
    if type(expected_count) is not int or not 1 <= expected_count <= 500:
        return False
    if request.get('argv') != ARGV or request.get('cwd') != 'tools/foundry/box':
        return False
    if receipt.get('outcome') != 'succeeded' or receipt.get('exitCode') != 0:
        return False
    streams = receipt.get('streams')
    if not isinstance(streams, dict) or set(streams) != {'stdout','stderr'}:
        return False
    for stream in streams.values():
        if not isinstance(stream, dict) or stream.get('truncated') is not False or not isinstance(stream.get('text'),str):
            return False
        raw = stream['text'].encode('utf-8')
        if stream.get('bytes') != len(raw) or stream.get('capturedBytes') != len(raw) or stream.get('sha256') != hashlib.sha256(raw).hexdigest():
            return False
    log = streams['stderr']['text']
    counts = re.findall(r'^Ran ([0-9]+) tests? in [0-9.]+s$', log, re.M)
    return counts == [str(expected_count)] and log.rstrip().endswith('\nOK') and len(re.findall(r'^test_.* \.\.\. ok$',log,re.M)) == expected_count

def qualify(request, job_id, status, expected_count):
    verified_terminal(request, job_id, status, IMAGE)
    return accept_suite(request, status['receipt'], expected_count)
