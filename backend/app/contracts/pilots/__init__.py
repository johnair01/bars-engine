"""Pilot contracts authored from live pages. Every number cites its source in a SourceRef or a comment."""
from .head_contract_001 import HEAD_CONTRACT_001, HEAD_CONTRACT_001_MPFB
from .mountain_passage_homestead import MOUNTAIN_PASSAGE_HOMESTEAD

PILOTS = {c.contract_id: c for c in (MOUNTAIN_PASSAGE_HOMESTEAD, HEAD_CONTRACT_001, HEAD_CONTRACT_001_MPFB)}
__all__ = ["HEAD_CONTRACT_001", "HEAD_CONTRACT_001_MPFB", "MOUNTAIN_PASSAGE_HOMESTEAD", "PILOTS"]
