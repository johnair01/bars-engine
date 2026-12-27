"""Runs every shared fixture through check_turn. The board copy (after NPG-15) must pass the same files."""
import pathlib, sys
import pytest
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from ratchet_turn import check_turn, load_fixture

FIX = sorted((pathlib.Path(__file__).parent / 'fixtures').glob('*.json'))


def test_fixtures_exist():
    assert len(FIX) >= 10


@pytest.mark.parametrize('path', FIX, ids=[p.stem for p in FIX])
def test_fixture(path):
    ledger, turn, accept = load_fixture(str(path))
    reasons = check_turn(ledger, turn)
    assert (not reasons) == accept, reasons
