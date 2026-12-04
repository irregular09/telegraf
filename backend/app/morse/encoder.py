"""Text -> Morse string and text -> ideal signal timings."""

from .codebook import CHAR_TO_MORSE, char_to_morse
from .timing import SignalEvent

# Durations in units (multiples of the dot duration).
DOT_UNITS: int = 1
DASH_UNITS: int = 3
SYMBOL_GAP_UNITS: int = 1
LETTER_GAP_UNITS: int = 3
WORD_GAP_UNITS: int = 7


def normalize(text: str) -> str:
    """Uppercase text, trim ends, and collapse internal whitespace runs to one space.

    Args:
        text: Any input text.

    Returns:
        The normalized text, e.g. ``"  sos   now "`` -> ``"SOS NOW"``.
    """
    return " ".join(text.upper().split())


def _normalized_words(text: str) -> list[str]:
    """Normalize ``text``, validate every character, and return its words.

    Raises:
        ValueError: if a non-whitespace character is not a Supported_Character.
    """
    normalized = normalize(text)
    for char in normalized:
        if char != " " and char not in CHAR_TO_MORSE:
            raise ValueError(f"Unsupported character for Morse encoding: {char!r}")
    return normalized.split(" ") if normalized else []


def encode_morse(text: str) -> str:
    """Convert text to a Morse_String ('.'/'-' , letters space-separated,
    words separated by ' / ').

    Args:
        text: Text made of Supported_Characters and whitespace.

    Returns:
        The Morse_String of the normalized text, e.g. ``"SOS"`` -> ``"... --- ..."``.
        Returns ``""`` for text that is empty after normalization.

    Raises:
        ValueError: if a non-whitespace character in the normalized text is not
            a Supported_Character. The message names the offending character.
    """
    words = _normalized_words(text)
    return " / ".join(" ".join(char_to_morse(char) for char in word) for word in words)


def encode_timings(text: str, unit: float) -> list[SignalEvent]:
    """Convert text to Ideal_Timings at the given unit (ms).

    Ends with an on-event; emits no trailing off-event. Returns [] for text that
    is empty after normalization.

    Args:
        text: Text made of Supported_Characters and whitespace.
        unit: Duration of one dot in milliseconds.

    Returns:
        Alternating on/off events: dots last 1 unit, dashes 3 units; gaps last
        1 unit between symbols, 3 units between letters and 7 units between words.

    Raises:
        ValueError: if a non-whitespace character in the normalized text is not
            a Supported_Character. The message names the offending character.
    """
    events: list[SignalEvent] = []
    for word_index, word in enumerate(_normalized_words(text)):
        if word_index > 0:
            events.append({"on": False, "ms": WORD_GAP_UNITS * unit})
        for letter_index, char in enumerate(word):
            if letter_index > 0:
                events.append({"on": False, "ms": LETTER_GAP_UNITS * unit})
            for symbol_index, symbol in enumerate(char_to_morse(char)):
                if symbol_index > 0:
                    events.append({"on": False, "ms": SYMBOL_GAP_UNITS * unit})
                units = DASH_UNITS if symbol == "-" else DOT_UNITS
                events.append({"on": True, "ms": units * unit})
    return events
