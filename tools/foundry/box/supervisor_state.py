"""Pure lifecycle decisions. Persist the latched outcome before stopping."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Decision:
    state: str
    stop: bool
    terminal: bool
    outcome: str | None = None

def decide(*, elapsed, timeout, cancelled, exit_code, cleanup_confirmed, latched=None):
    if latched not in (None, "cancelled", "timeout", "succeeded", "failed"):
        raise ValueError("invalid latched outcome")
    if latched is not None:
        outcome = latched
    elif cancelled:
        outcome = "cancelled"
    elif elapsed >= timeout:
        outcome = "timeout"
    elif exit_code is None:
        return Decision("running", False, False)
    else:
        outcome = "succeeded" if exit_code == 0 else "failed"
    if not cleanup_confirmed:
        return Decision("cleanup_pending", True, False, outcome)
    return Decision(outcome, False, True, outcome)
