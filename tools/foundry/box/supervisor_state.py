"""Pure lifecycle decisions. No process execution or authorization."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Decision:
    state: str
    stop: bool
    terminal: bool

def decide(*, elapsed, timeout, cancelled, exit_code, cleanup_confirmed):
    if cancelled:
        outcome = "cancelled"
    elif elapsed >= timeout and exit_code is None:
        outcome = "timeout"
    elif exit_code is None:
        return Decision("running", False, False)
    else:
        outcome = "succeeded" if exit_code == 0 else "failed"
    if not cleanup_confirmed:
        return Decision("cleanup_pending", True, False)
    return Decision(outcome, False, True)
