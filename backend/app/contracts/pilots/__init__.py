"""Pilot contracts authored from live pages. Every number cites its source in a SourceRef or a comment."""
from .head_contract_001 import HEAD_CONTRACT_001
from .mountain_passage_homestead import MOUNTAIN_PASSAGE_HOMESTEAD

PILOTS = {c.contract_id: c for c in (MOUNTAIN_PASSAGE_HOMESTEAD, HEAD_CONTRACT_001)}
__all__ = ["HEAD_CONTRACT_001", "MOUNTAIN_PASSAGE_HOMESTEAD", "PILOTS"]
