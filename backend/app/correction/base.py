"""Corrector interface, result type, and the factory that picks the active corrector.

This is the only place that decides which corrector is used. The API layer must
obtain a corrector through `get_corrector()` and never construct one directly.
"""

import logging
import os
from dataclasses import dataclass
from typing import Literal, Protocol

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CorrectionResult:
    """A correction suggestion for a piece of decoded text.

    `original` is the text exactly as received, `corrected` is the suggested
    rewrite, `suggestions` are word completions or alternatives for the last word,
    and `source` records which corrector produced the result.
    """

    original: str
    corrected: str
    suggestions: list[str]
    source: Literal["llm", "fallback"]


class Corrector(Protocol):
    """Interface every corrector implementation must satisfy."""

    def correct(self, text: str) -> CorrectionResult:
        """Return a correction suggestion for text. Never mutates the input."""
        ...


_fallback: Corrector | None = None


def get_corrector() -> Corrector:
    """Return the active corrector.

    Returns the shared FallbackCorrector when LLM_PROVIDER is unset or empty. No
    LLM corrector exists in this MVP, so a set LLM_PROVIDER logs a warning and also
    returns the FallbackCorrector.
    """
    global _fallback
    # Imported here because fallback.py imports CorrectionResult from this module.
    from app.correction.fallback import FallbackCorrector

    if _fallback is None:
        _fallback = FallbackCorrector()

    provider = os.environ.get("LLM_PROVIDER", "").strip()
    if provider:
        logger.warning(
            "LLM_PROVIDER=%r is set, but no LLM corrector is implemented yet; "
            "using the fallback corrector.",
            provider,
        )
    return _fallback
