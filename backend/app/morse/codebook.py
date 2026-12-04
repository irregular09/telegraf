"""Character <-> Morse code tables shared by the encoder and decoder.

``CHAR_TO_MORSE`` is the single source of truth. ``MORSE_TO_CHAR`` is derived
from it at import time, so the two tables can never drift apart.
"""

UNKNOWN_CHAR: str = "?"

CHAR_TO_MORSE: dict[str, str] = {
    # Letters
    "A": ".-",
    "B": "-...",
    "C": "-.-.",
    "D": "-..",
    "E": ".",
    "F": "..-.",
    "G": "--.",
    "H": "....",
    "I": "..",
    "J": ".---",
    "K": "-.-",
    "L": ".-..",
    "M": "--",
    "N": "-.",
    "O": "---",
    "P": ".--.",
    "Q": "--.-",
    "R": ".-.",
    "S": "...",
    "T": "-",
    "U": "..-",
    "V": "...-",
    "W": ".--",
    "X": "-..-",
    "Y": "-.--",
    "Z": "--..",
    # Digits
    "0": "-----",
    "1": ".----",
    "2": "..---",
    "3": "...--",
    "4": "....-",
    "5": ".....",
    "6": "-....",
    "7": "--...",
    "8": "---..",
    "9": "----.",
    # Punctuation
    ".": ".-.-.-",
    ",": "--..--",
    "?": "..--..",
    "!": "-.-.--",
    "'": ".----.",
    "-": "-....-",
    "/": "-..-.",
}

MORSE_TO_CHAR: dict[str, str] = {code: char for char, code in CHAR_TO_MORSE.items()}

# Each Morse sequence must be unique, otherwise the inversion above loses entries.
assert len(MORSE_TO_CHAR) == len(CHAR_TO_MORSE), "Morse sequences must be unique"


def char_to_morse(char: str) -> str:
    """Return the Morse sequence for a single supported character.

    Args:
        char: One Supported_Character (A-Z, 0-9, or ``. , ? ! ' - /``).
            Lowercase letters are not accepted; normalize text first.

    Returns:
        The dot/dash sequence for ``char``, e.g. ``".-"`` for ``"A"``.

    Raises:
        KeyError: if ``char`` is not a Supported_Character.
    """
    return CHAR_TO_MORSE[char]


def morse_to_char(sequence: str) -> str:
    """Return the character for a Morse sequence, or ``"?"`` if it is unknown.

    Args:
        sequence: A dot/dash sequence for one letter, e.g. ``"..."``.

    Returns:
        The matching Supported_Character, or ``"?"`` when ``sequence`` is not
        in the codebook. Never raises.
    """
    return MORSE_TO_CHAR.get(sequence, UNKNOWN_CHAR)
