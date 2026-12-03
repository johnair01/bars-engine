# Council Assignment 001
## Ruling
Work exists independently of assignment. Unassigned is not held. An ordinary ready ticket can remain in the holding pen indefinitely without being automatically reassigned after explicit unassignment.
## Requirements
- Represent absence of assignment explicitly (candidate nullable lane); no fake worker lane.
- Separate eligibility/preferences, assignment, lifecycle, and access domain. Private execution jobs retain their dedicated security domain and are excluded from ordinary holding-pen reads and moves, including null-lane cases.
- Assign only eligible authorized lanes; Freebuff explicit-only, DeepAI build-only, Zo and Calrunian explicit-only. No eligible available lane means unassigned, never an ineligible fallback.
- Unassign ready ordinary tickets atomically, preserve identity, provenance, attempts, result and eligibility. Explicit unassignment suppresses automatic assignment until explicit opt-in or assignment.
- Claimed tickets cannot be unassigned until safely released; never bypass execution cleanup/fencing. Held remains held independently of assignment. Terminal history remains intact.
- Holding pen supports listing, assignment, unassignment and transfer under existing Council authority. No worker may claim unassigned work without an authorized atomic assignment.
## Acceptance
Create without eligible worker; assign/unassign/reassign; no immediate bounce; preserve history; concurrent claim/unassign only one wins; unauthorized requests refused; private execution marker never appears in holding pen; existing routing/lease regressions pass.
## Non-goals
No production migration or activation, no new scheduler, no duplicate queue.