# Plan
1. Audit actual host and authorization, existing artifact store, queue schema and OAuth tool policy.
2. Implement typed request validation and immutable execution envelope; use dedicated lane and fenced claim lifecycle. Add MCP capability, submit, status, logs, cancel, artifacts handlers with requester authorization.
3. Build independent broker and disposable OS-isolated executor; evaluate rootless container or equivalent against actual host capabilities. No fallback to plain subprocess. Broker stages trusted commit without exposing credentials; sandbox gets only disposable checkout and bounded output volume.
4. Add tests for all lifecycle and isolation cases. Verify in staging before deployment. Bootstrap only with explicit installation approval; pin code and provide rollback.
5. Run Remote Terminal Proof 001 and independently read receipt. Keep existing worker untouched.
