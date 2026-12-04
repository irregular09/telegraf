"""Tests for the character <-> Morse codebook."""

import string

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.morse.codebook import (
    CHAR_TO_MORSE,
    MORSE_TO_CHAR,
    UNKNOWN_CHAR,
    char_to_morse,
    morse_to_char,
)

SUPPORTED_CHARACTERS = string.ascii_uppercase + string.digits + ".,?!'-/"

unknown_sequences = st.text(alphabet=".-", min_size=1, max_size=12).filter(
    lambda seq: seq not in MORSE_TO_CHAR
)


# --- Example tests -----------------------------------------------------------


@pytest.mark.parametrize(
    ("char", "morse"),
    [
        ("A", ".-"),
        ("E", "."),
        ("S", "..."),
        ("O", "---"),
        ("Z", "--.."),
        ("0", "-----"),
        ("5", "....."),
        ("?", "..--.."),
        ("/", "-..-."),
    ],
)
def test_known_char_to_morse(char: str, morse: str) -> None:
    assert char_to_morse(char) == morse
    assert morse_to_char(morse) == char


def test_codebook_covers_exactly_the_supported_characters() -> None:
    assert set(CHAR_TO_MORSE) == set(SUPPORTED_CHARACTERS)


def test_unknown_sequence_returns_question_mark() -> None:
    assert morse_to_char("........") == "?"


def test_unsupported_character_raises_key_error() -> None:
    with pytest.raises(KeyError):
        char_to_morse("a")


# --- Property tests ----------------------------------------------------------


# Feature: morse-engine, Property 1: Reverse lookup is a true inverse
# **Validates: Requirements 1.1, 1.2, 1.3**
@settings(max_examples=200)
@given(char=st.sampled_from(SUPPORTED_CHARACTERS))
def test_reverse_lookup_is_true_inverse(char: str) -> None:
    sequence = char_to_morse(char)
    assert sequence != ""
    assert set(sequence) <= {".", "-"}
    # Unique: no other character shares this sequence.
    assert [c for c, s in CHAR_TO_MORSE.items() if s == sequence] == [char]
    assert morse_to_char(sequence) == char


# Feature: morse-engine, Property 2: Unknown sequences are reported as absent
# **Validates: Requirements 1.4**
@settings(max_examples=200)
@given(sequence=unknown_sequences)
def test_unknown_sequences_are_reported_as_absent(sequence: str) -> None:
    assert sequence not in CHAR_TO_MORSE.values()
    assert morse_to_char(sequence) == UNKNOWN_CHAR == "?"
