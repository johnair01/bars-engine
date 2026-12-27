# Bridge 006 — Installer (draft)

## Observed baseline
User supplied installed worker source and systemd output 2026-12-02. Reported installed SHA256 d66a693f63d3f5e3af2373e8ea70ccf3013686acf7e6f54dece0b1bb763e0067; timer active. Chat transcript is escaped and not byte-identical; do not claim fingerprint verification of reconstructed source. Worker /usr/local/libexec/foundry-worker.py, service user wb, RuntimeMaxSec 240, NoNewPrivileges, PrivateTmp, UMask 0077; timer OnBootSec and OnUnitInactiveSec 30s. Council token from environment file, never collect contents. Worker polls calrunian ready tickets, exact title Foundry operation: routing-001, claims by ID, checks brief foundry-op:routing-001, pinned HEAD 5b4e79861dc31e6483ea5b5abab519ae023cf61b, git diff --quiet HEAD, fixed node command, 60s timeout, 21 PASS lines and summary, publishes done/failed receipt with stdout hash. Exceptions release with hold.

## Requirements
Preserve routing-001 regression. Separate installation approval from execution tickets. Fixed trusted repository and exact approved commit, independently authorized manifest, bounded allowlisted entry points, stage in isolated workspace without Council credentials, reject untracked/modified files and unsafe paths, test before atomic activation, preserve rollback. No arbitrary commands or automatic execution of repository registry changes. Installer cannot update its own authority policy through an ordinary ticket. Report commit, test results, operation identity, receipt hash and activation outcome. Distinguish receipt hash schemes explicitly. Existing Apprentice ticket remains held until compatible dispatch and evidence verified. Do not claim an administrative hold is failure.

## Gates
Recover byte-exact baseline without secrets; implement and test installer in isolated environment; approve bootstrap; verify old operation; install inventory; execute existing undertaking and retrieve receipt. No production deployment authorized by this draft alone.
