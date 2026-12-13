# Operational adoption: broker lifecycle pilot

Existing Foreman installer, lifecycle dispatcher and execution queue; no new queue.
Candidate only. Do not install or enable from a draft PR.

## Independent release gate
- Pin the reviewed revision, successful exact-revision checks and independent reviewer.
- Review root-side Python import paths, staging script, fixed unit, recovery and
  credential separation. A CI pass is not authorization.
- Operator verifies host identity through existing trusted SSH configuration.
- Run the read-only preflight below on the target before approving any mutation.

## Preflight
```sh
sudo /usr/bin/systemctl show bars-execution-broker.service -p ActiveState -p SubState -p User -p Group -p FragmentPath
sudo /usr/bin/readlink -e /opt/bars-execution
sudo /usr/bin/stat -c '%U %G %a %n' /etc/bars-execution /etc/bars-execution/approved-commits /etc/bars-execution/runtime.env /home/bars-exec/gateway/journal
sudo /usr/bin/find /home/bars-exec/gateway/journal -maxdepth 1 -name '*.json' -printf '%f\n'
```
Do not print runtime.env, tokens, journal contents or environment. A real directory
rather than a versioned root-owned symlink is an explicit migration blocker.
Any unresolved journal requires independent reconciliation. These checks do not
establish full runtime quiescence or confirm gateway queue health.

## Admission and adoption
1. Independently review the candidate and approve release; merge/deploy with
   existing production release process, keeping lifecycle disabled.
2. Authorized operator provisions separate lifecycle credential and root-owned
   reviewed worker installation, policy (OAuth requester hash, box-001, named
   operations, expiry/revocation), private journal, fixed installer, and exact
   release approval. Never place a credential in Council, chat or a repository.
   The current implementation has no automatic trusted release issuer, and
   no installed lifecycle polling service: both are explicit residuals.
3. Qualify isolated lifecycle claim/receipt and recovery before enabling remote
   lifecycle admission. Confirm ordinary broker cannot claim lifecycle jobs.
4. Exercise an independently approved stage then activate. Compare actual
   service revision, independent downstream job receipt and retained evidence.
5. Repeat with a second independently approved revision under the same policy.
   Verify duplicate intent does not repeat side effects and revoked intent is denied.
6. On uncertain mutation, stop issuing new lifecycle requests; reconcile actual
   host, journal and queue before independently authorized rollback. No blind replay.

## Shared evidence
Preserve one receipt per operation including exact revision, request/claim identity,
operation, verified result, receipt digest, independent downstream observation,
manual interventions, elapsed time and explicit unresolved conditions.
Calrunian Commons: live scoped execution from ChatGPT.
Operational Adoption: an independently exercised service, safe replay/recovery.
Foundry Ascension: reusable adoption without intermediate author continuations.
Do not close any ancestor solely because a receipt is linked.
