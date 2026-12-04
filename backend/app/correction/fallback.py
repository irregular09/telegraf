"""Local fallback corrector: embedded word list plus `difflib` similarity.

Uses only the Python standard library, so correction keeps working without any
network service or LLM provider.
"""

import difflib

from app.correction.base import CorrectionResult
from app.correction.words import WORD_LIST, WORD_SET

SIMILARITY_CUTOFF = 0.75
MAX_SUGGESTIONS = 5


def correct_word(word: str) -> str:
    """Return the corrected form of one uppercase word.

    A word in the Word_List is kept as is. Otherwise the closest Word_List entry
    with a `difflib` similarity ratio of at least SIMILARITY_CUTOFF replaces it. If
    no entry is that close, the word is kept unchanged.
    """
    if word in WORD_SET:
        return word
    matches = difflib.get_close_matches(word, WORD_LIST, n=1, cutoff=SIMILARITY_CUTOFF)
    return matches[0] if matches else word


def suggest(last_word: str) -> list[str]:
    """Return up to MAX_SUGGESTIONS distinct Word_List entries for an uppercase word.

    Prefix completions (entries that start with `last_word` and differ from it,
    shortest first, then alphabetical) come first, followed by `difflib` close
    matches. Duplicates are removed while keeping the first occurrence.
    """
    completions = sorted(
        (w for w in WORD_LIST if w.startswith(last_word) and w != last_word),
        key=lambda w: (len(w), w),
    )
    close = difflib.get_close_matches(
        last_word, WORD_LIST, n=MAX_SUGGESTIONS, cutoff=SIMILARITY_CUTOFF
    )
    return list(dict.fromkeys([*completions, *close]))[:MAX_SUGGESTIONS]


class FallbackCorrector:
    """Corrector that repairs near-miss words using the embedded Word_List."""

    def correct(self, text: str) -> CorrectionResult:
        """Return a correction suggestion for text with `source="fallback"`.

        The text is uppercased and split on any whitespace. Each word is passed
        through `correct_word`, and the results are joined by single spaces.
        Suggestions are computed for the last word; text with no words gets none.
        """
        words = text.upper().split()
        corrected = " ".join(correct_word(w) for w in words)
        suggestions = suggest(words[-1]) if words else []
        return CorrectionResult(
            original=text,
            corrected=corrected,
            suggestions=suggestions,
            source="fallback",
        )
