"""Read-only release readiness; never issues or changes execution grants."""
import re


def readiness(revision, gateway_commits, mirror_commits, broker_commits,
              reviewed_revision):
    if not isinstance(revision, str) or not re.fullmatch(r'[0-9a-f]{40}', revision):
        raise ValueError('exact revision required')
    checks = {
        'independent_review': reviewed_revision == revision,
        'trusted_mirror': revision in mirror_commits,
        'gateway_grant': revision in gateway_commits,
        'broker_allowlist': revision in broker_commits,
    }
    return {'revision': revision, 'ready': all(checks.values()),
            'missing': [k for k, v in checks.items() if not v],
            'checks': checks, 'scope': 'exact-revision-python',
            'authority_changed': False}
