# Council ledger review

A Council chat with post_ticket access can request review of one immutable Council record. Supply ledgerRecord with the record ID, title, brief, ruling and source. Include the campaign, quest, actor, evidence, signature status and observed outcome in the brief. Cite the actual standing ruling and the originating chat. Never include private credentials or financial details.

On servers running this change, a cached client can instead start the title with [Ledger review] and include record:<id> in the brief. Do not rely on that convention on older servers. Verify state held via read_ticket. A duplicate returns the existing ticket ID. Use a new record revision for materially new evidence.

The signed-in board owner steers the hold to one lane in the harbour. Assignment authorizes review only. The reviewer checks the record exists, returns evidence and any proposed graph placement to the owner. No ledger, score, token or payout operation runs here.
