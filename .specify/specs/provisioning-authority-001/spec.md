# Provisioning Authority 001
Goal: complete First Light 002 through Council Gateway without recurring human shell intervention.
Inherit the existing broker, Council identity, exact revision approval, receipts and Custodian policy. No new paid infrastructure.
## Authority
Unprivileged provisioning worker may fetch canonical repository revisions, pull approved Node 22 images, install dependencies in isolated preparation containers, run fixed qualification recipes, and submit evidence. No production credentials, arbitrary root commands, self-modification of policy, or unrestricted host mounts.
A separately installed root-owned helper may publish only validated artifacts into a fixed namespace. It must never execute scripts supplied by a candidate revision as root. Activation is separate and requires a qualified release and existing policy authorization; broker/security-policy replacement remains independently approved.
## Contract
Typed requests: instrument enum, exact revision, recipe enum, idempotency key. No shell strings, URLs, destination paths or arbitrary environment. Durable status and bounded logs scoped to requester. Reject unknown fields. Pin resolved image and record dependency lock digest. Fail closed on unknown recovery state.
## Acceptance
1. Negative tests reject traversal, unauthorized identity, unknown recipe, replay conflict, symlink escape and privilege expansion.
2. One authenticated request stages and qualifies Node development, returning actual logs and immutable artifact provenance.
3. Existing Python broker remains functional.
4. No activation on failed qualification.
5. Human intervention limited to one independently approved installation of fixed helper and worker.
## Six Faces review
Shaman: reduce repetitive operator burden. Challenger: adversarial input and recovery tests. Regent: preserve existing authority and receipts. Architect: typed separation of preparation/publication. Diplomat: clear failure and remediation messages. Sage: smallest end-to-end proof, no additional research prerequisites. These are review criteria, not independent signoffs.
