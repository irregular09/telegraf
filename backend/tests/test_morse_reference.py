"""The frontend Morse reference card must match the backend codebook."""

import re
import string
from pathlib import Path

from app.morse.codebook import char_to_morse

REFERENCE_JS = Path(__file__).resolve().parents[2] / "frontend/js/morse-reference.js"


def test_reference_card_codes_match_codebook() -> None:
    """Every A-Z entry in LETTER_CODES equals the codebook, with none missing."""
    source = REFERENCE_JS.read_text(encoding="utf-8")
    pattern = r"LETTER_CODES = Object\.freeze\(\{(.*?)\}\)"
    table = re.search(pattern, source, re.DOTALL)
    assert table is not None, "LETTER_CODES table not found in morse-reference.js"

    pairs = re.findall(r'\b([A-Z]): "([.-]+)"', table.group(1))
    codes = dict(pairs)

    assert len(pairs) == len(codes), "a letter appears twice in LETTER_CODES"
    assert codes == {letter: char_to_morse(letter) for letter in string.ascii_uppercase}
