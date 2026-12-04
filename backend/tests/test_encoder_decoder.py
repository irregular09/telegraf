"""Tests for ``app.morse.encoder`` and ``app.morse.decoder``."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.morse.codebook import CHAR_TO_MORSE
from app.morse.decoder import decode_events, decode_morse
from app.morse.encoder import encode_morse, encode_timings, normalize

# ---------------------------------------------------------------------------
# Shared strategies
# ---------------------------------------------------------------------------

SUPPORTED_CHARACTERS = "".join(sorted(CHAR_TO_MORSE))
WHITESPACE = " \t\n"

# Any text at all, including unicode whitespace and unsupported characters.
any_text = st.text()

# Text made only of Supported_Characters (either case) and whitespace.
supported_text = st.text(
    alphabet=st.sampled_from(SUPPORTED_CHARACTERS + SUPPORTED_CHARACTERS.lower())
    | st.sampled_from(WHITESPACE),
    max_size=40,
)

units = st.floats(min_value=60, max_value=1500, allow_nan=False, allow_infinity=False)

scale_factors = st.floats(
    min_value=0.5, max_value=3, allow_nan=False, allow_infinity=False
)


# ---------------------------------------------------------------------------
# Encoder
# ---------------------------------------------------------------------------


# Feature: morse-engine, Property 3: Normalization is idempotent and whitespace-collapsing
@settings(max_examples=200)
@given(text=any_text)
def test_normalize_is_idempotent_and_collapses_whitespace(text: str) -> None:
    """**Validates: Requirements 2.1**"""
    normalized = normalize(text)

    assert normalize(normalized) == normalized
    assert normalized == normalized.strip()
    assert "  " not in normalized
    assert all(char == " " or not char.isspace() for char in normalized)


def test_normalize_uppercases_trims_and_collapses() -> None:
    """**Validates: Requirements 2.1**"""
    assert normalize("  sos \t\n  now ") == "SOS NOW"


def test_encode_morse_sos_example() -> None:
    """**Validates: Requirements 3.1, 3.2**"""
    assert encode_morse("sos") == "... --- ..."
    assert encode_morse("I AM") == ".. / .- --"


def test_encode_morse_rejects_unsupported_character_by_name() -> None:
    """**Validates: Requirements 2.2**"""
    with pytest.raises(ValueError, match="'@'"):
        encode_morse("HI @ YOU")


def test_encode_timings_rejects_unsupported_character_by_name() -> None:
    """**Validates: Requirements 2.2**"""
    with pytest.raises(ValueError, match="'#'"):
        encode_timings("A#", 100.0)


@pytest.mark.parametrize("text", ["", "   ", "\t\n "])
def test_encoder_returns_empty_for_blank_text(text: str) -> None:
    """**Validates: Requirements 2.3**"""
    assert encode_morse(text) == ""
    assert encode_timings(text, 100.0) == []


def test_encode_timings_example_durations() -> None:
    """``"AE I"`` yields dot/dash, symbol, letter and word gaps in units.

    **Validates: Requirements 4.1, 4.2, 4.3, 4.4**
    """
    unit = 100.0
    expected = [
        {"on": True, "ms": 1 * unit},  # A: .
        {"on": False, "ms": 1 * unit},
        {"on": True, "ms": 3 * unit},  # A: -
        {"on": False, "ms": 3 * unit},  # letter gap
        {"on": True, "ms": 1 * unit},  # E: .
        {"on": False, "ms": 7 * unit},  # word gap
        {"on": True, "ms": 1 * unit},  # I: .
        {"on": False, "ms": 1 * unit},
        {"on": True, "ms": 1 * unit},  # I: .
    ]
    assert encode_timings("ae  i", unit) == expected


@pytest.mark.parametrize("text", ["E", "SOS ", "I AM THIRSTY  "])
def test_encode_timings_has_no_trailing_off_event(text: str) -> None:
    """**Validates: Requirements 4.4**"""
    events = encode_timings(text, 120.0)

    assert events[0]["on"] is True
    assert events[-1]["on"] is True


# ---------------------------------------------------------------------------
# Decoder
# ---------------------------------------------------------------------------


# Feature: morse-engine, Property 4: Text round trip
@settings(max_examples=200)
@given(text=supported_text)
def test_text_round_trip(text: str) -> None:
    """**Validates: Requirements 3.1, 3.2, 3.3, 3.4**"""
    assert decode_morse(encode_morse(text)) == normalize(text)


def test_decode_morse_sos_example() -> None:
    """**Validates: Requirements 3.3**"""
    assert decode_morse("... --- ...") == "SOS"


def test_i_am_thirsty_round_trips() -> None:
    """**Validates: Requirements 3.1, 3.2, 3.3, 3.4**"""
    morse = encode_morse("I AM THIRSTY")

    assert morse == ".. / .- -- / - .... .. .-. ... - -.--"
    assert decode_morse(morse) == "I AM THIRSTY"


def test_decode_morse_unknown_sequence_is_question_mark() -> None:
    """**Validates: Requirements 3.3**"""
    assert decode_morse("... ........ ...") == "S?S"


# Feature: morse-engine, Property 5: Timing round trip
@settings(max_examples=200)
@given(text=supported_text, unit=units)
def test_timing_round_trip(text: str, unit: float) -> None:
    """**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.6**"""
    assert decode_events(encode_timings(text, unit), unit) == normalize(text)


# Feature: morse-engine, Property 6: Scale invariance
@settings(max_examples=200)
@given(text=supported_text, unit=units, k=scale_factors)
def test_scale_invariance(text: str, unit: float, k: float) -> None:
    """**Validates: Requirements 5.7**"""
    events = encode_timings(text, unit)
    scaled = [{"on": event["on"], "ms": event["ms"] * k} for event in events]

    assert decode_events(scaled, unit * k) == decode_events(events, unit)


jitter_factors = st.floats(
    min_value=0.7, max_value=1.3, allow_nan=False, allow_infinity=False
)


# Feature: morse-engine, Property 7: Jitter tolerance
@settings(max_examples=200)
@given(text=supported_text, unit=units, data=st.data())
def test_jitter_tolerance(text: str, unit: float, data: st.DataObject) -> None:
    """**Validates: Requirements 5.8**"""
    events = encode_timings(text, unit)
    factors = data.draw(
        st.lists(jitter_factors, min_size=len(events), max_size=len(events)),
        label="jitter_factors",
    )
    jittered = [
        {"on": event["on"], "ms": event["ms"] * factor}
        for event, factor in zip(events, factors, strict=True)
    ]

    assert decode_events(jittered, unit) == normalize(text)


MORSE_TO_CHAR = {code: char for char, code in CHAR_TO_MORSE.items()}
DECODED_ALPHABET = set(SUPPORTED_CHARACTERS) | {"?", " "}

# Finite floats only: Requirement 6 covers zero and negative values, not NaN/inf.
any_ms = st.floats(min_value=-1e6, max_value=1e6, allow_nan=False, allow_infinity=False)
any_unit = st.floats(
    min_value=-1500, max_value=1500, allow_nan=False, allow_infinity=False
) | st.sampled_from([0.0, -0.0, -1.0])

any_events = st.lists(st.fixed_dictionaries({"on": st.booleans(), "ms": any_ms}))

# Dot/dash sequences of any length, most of which are not in the codebook.
dot_dash_tokens = st.text(alphabet=".-", min_size=1, max_size=8)


# Feature: morse-engine, Property 8: Total decoder
@settings(max_examples=200)
@given(events=any_events, unit=any_unit)
def test_decode_events_is_total(events: list, unit: float) -> None:
    """**Validates: Requirements 6.1, 6.2, 6.3, 6.4**"""
    decoded = decode_events(events, unit)

    assert isinstance(decoded, str)
    assert set(decoded) <= DECODED_ALPHABET
    assert decoded == decoded.strip()
    assert "  " not in decoded
    if not any(event["on"] for event in events):
        assert decoded == ""


# Feature: morse-engine, Property 8: Total decoder
@settings(max_examples=200)
@given(morse=st.text(alphabet=".- /", max_size=60))
def test_decode_morse_is_total(morse: str) -> None:
    """**Validates: Requirements 6.4**"""
    decoded = decode_morse(morse)

    assert isinstance(decoded, str)
    assert set(decoded) <= DECODED_ALPHABET


# Feature: morse-engine, Property 8: Total decoder
@settings(max_examples=200)
@given(tokens=st.lists(dot_dash_tokens, max_size=10))
def test_decode_morse_unknown_sequences_are_question_marks(tokens: list[str]) -> None:
    """**Validates: Requirements 6.4**"""
    expected = "".join(MORSE_TO_CHAR.get(token, "?") for token in tokens)

    assert decode_morse(" ".join(tokens)) == expected


@pytest.mark.parametrize("unit", [100.0, 0.0, -50.0])
def test_decode_events_empty_list_is_empty_string(unit: float) -> None:
    """**Validates: Requirements 6.1, 6.3**"""
    assert decode_events([], unit) == ""


def test_decode_events_zero_and_negative_durations_and_unit() -> None:
    """**Validates: Requirements 6.2, 6.3**"""
    events = [
        {"on": True, "ms": 0.0},
        {"on": False, "ms": -100.0},
        {"on": True, "ms": -5.0},
    ]

    # Non-positive presses are never longer than the dash limit, so both are dots.
    assert decode_events(events, 100.0) == "I"
    assert decode_events(events, 0.0) == "I"
    assert decode_events(events, -100.0) == "I"


unknown_tokens = dot_dash_tokens.filter(lambda token: token not in MORSE_TO_CHAR)


def tokens_to_events(tokens: list[str], unit: float) -> list[dict]:
    """Ideal timings for dot/dash letters: 1/3-unit marks, 1-unit and 3-unit gaps."""
    events: list[dict] = []
    for index, token in enumerate(tokens):
        if index:
            events.append({"on": False, "ms": 3 * unit})
        for position, symbol in enumerate(token):
            if position:
                events.append({"on": False, "ms": 1 * unit})
            events.append({"on": True, "ms": (1 if symbol == "." else 3) * unit})
    return events


# Feature: morse-engine, Property 9: Unknown letters decode to '?'
@settings(max_examples=200)
@given(
    before=st.lists(dot_dash_tokens, max_size=4),
    unknown=unknown_tokens,
    after=st.lists(dot_dash_tokens, max_size=4),
    unit=units,
)
def test_decode_events_unknown_letter_is_question_mark(
    before: list[str], unknown: str, after: list[str], unit: float
) -> None:
    """**Validates: Requirements 5.5**"""
    tokens = [*before, unknown, *after]
    decoded = decode_events(tokens_to_events(tokens, unit), unit)

    assert decoded == "".join(MORSE_TO_CHAR.get(token, "?") for token in tokens)
    assert decoded[len(before)] == "?"


def test_decode_events_unknown_letter_example() -> None:
    """``...`` then eight dots then ``...`` decodes to ``"S?S"``.

    **Validates: Requirements 5.5**
    """
    events = tokens_to_events(["...", "........", "..."], 100.0)

    assert decode_events(events, 100.0) == "S?S"
