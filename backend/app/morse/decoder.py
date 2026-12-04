"""Decode Morse strings and timed signal events back to text.

Both decoders are total: they never raise, and any dot/dash sequence that is not in
the codebook decodes to ``"?"``.
"""

from .codebook import morse_to_char
from .timing import (
    DASH_THRESHOLD,
    LETTER_GAP_THRESHOLD,
    WORD_GAP_THRESHOLD,
    SignalEvent,
)

_MIN_UNIT: float = 1e-9
"""Stand-in for a zero, negative, or NaN unit so comparisons stay well defined."""


def decode_morse(morse: str) -> str:
    """Convert a Morse_String to text, decoding unknown sequences as ``"?"``.

    Args:
        morse: Dots and dashes with one space between letters and ``" / "``
            between words, e.g. ``"... --- ..."``.

    Returns:
        The decoded text with words separated by single spaces. Empty letter
        fields (from extra spaces) are skipped, so ``""`` decodes to ``""``.
    """
    words = []
    for word in morse.split(" / "):
        letters = [morse_to_char(letter) for letter in word.split(" ") if letter]
        if letters:
            words.append("".join(letters))
    return " ".join(words)


def decode_events(events: list[SignalEvent], unit: float) -> str:
    """Convert timed signal events to text, tolerating irregular rhythm.

    On-events longer than ``DASH_THRESHOLD`` units are dashes, the rest are dots.
    Off-events longer than ``LETTER_GAP_THRESHOLD`` units end the current letter,
    and those longer than ``WORD_GAP_THRESHOLD`` units also end the word.

    Args:
        events: Signal events in order, each ``{"on": bool, "ms": float}``.
        unit: The dot duration in milliseconds. A zero, negative, or NaN unit is
            replaced by a tiny positive value; the result is then degenerate but
            still a string.

    Returns:
        The decoded text, with ``"?"`` for unknown letters and single spaces
        between words. Returns ``""`` for an empty event list. Never raises for
        well-formed events, including zero, negative, or non-finite durations.
    """
    if not events:
        return ""
    if not unit > 0:
        unit = _MIN_UNIT

    dash_limit = DASH_THRESHOLD * unit
    letter_gap = LETTER_GAP_THRESHOLD * unit
    word_gap = WORD_GAP_THRESHOLD * unit

    output: list[str] = []
    letter: list[str] = []

    def close_letter() -> None:
        if letter:
            output.append(morse_to_char("".join(letter)))
            letter.clear()

    for event in events:
        ms = event["ms"]
        if event["on"]:
            letter.append("-" if ms > dash_limit else ".")
        elif ms > word_gap:
            close_letter()
            # Skip leading and repeated word breaks so the text has single spaces.
            if output and output[-1] != " ":
                output.append(" ")
        elif ms > letter_gap:
            close_letter()

    close_letter()
    return "".join(output).rstrip(" ")
