"""Tests for unit-time calibration in ``app.morse.timing``."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.morse.decoder import decode_events
from app.morse.timing import estimate_unit, estimate_unit_from_dots_and_dashes

units = st.floats(min_value=60, max_value=1500, allow_nan=False, allow_infinity=False)
jitters = st.floats(min_value=-0.2, max_value=0.2, allow_nan=False)
positive_durations = st.floats(
    min_value=1e-3, max_value=1e6, allow_nan=False, allow_infinity=False
)
non_positive_durations = st.floats(max_value=0, allow_nan=False, allow_infinity=False)


# Feature: morse-engine, Property 10: Calibration recovers the unit within tolerance
@settings(max_examples=200)
@given(unit=units, factors=st.lists(jitters, min_size=1, max_size=50))
def test_estimate_unit_recovers_unit_from_jittered_dots(
    unit: float, factors: list[float]
) -> None:
    """**Validates: Requirements 7.1, 7.2**"""
    durations = [unit * (1 + factor) for factor in factors]

    estimate = estimate_unit(durations)

    assert isinstance(estimate, float)
    assert abs(estimate - unit) <= 0.25 * unit


# Feature: morse-engine, Property 11: Calibration rejects invalid input
@settings(max_examples=200)
@given(
    valid=st.lists(positive_durations, max_size=20),
    invalid=non_positive_durations,
    data=st.data(),
)
def test_estimate_unit_rejects_non_positive_duration(
    valid: list[float], invalid: float, data: st.DataObject
) -> None:
    """**Validates: Requirements 7.4**"""
    position = data.draw(st.integers(min_value=0, max_value=len(valid)))
    durations = [*valid[:position], invalid, *valid[position:]]

    with pytest.raises(ValueError) as err:
        estimate_unit(durations)

    assert repr(invalid) in str(err.value)


def test_estimate_unit_rejects_empty_list() -> None:
    """**Validates: Requirements 7.3**"""
    with pytest.raises(ValueError, match="no durations were provided"):
        estimate_unit([])


def test_estimate_unit_names_zero_duration() -> None:
    """**Validates: Requirements 7.4**"""
    with pytest.raises(ValueError, match=r"0\.0"):
        estimate_unit([100.0, 0.0, 110.0])


def test_estimate_unit_on_exact_dots_returns_unit() -> None:
    """Perfect dots at 120 ms calibrate to exactly 120 ms."""
    assert estimate_unit([120.0, 120.0, 120.0]) == 120.0


# --- Dot + dash calibration --------------------------------------------------

dot_lengths = st.floats(min_value=20, max_value=2000, allow_nan=False)
dash_ratios = st.floats(min_value=2, max_value=4, allow_nan=False)


# Feature: dot-dash-calibration: the user's own dots and dashes classify correctly
@settings(max_examples=200)
@given(dot=dot_lengths, ratio=dash_ratios, count=st.integers(min_value=1, max_value=5))
def test_dot_dash_unit_separates_users_dots_from_dashes(
    dot: float, ratio: float, count: int
) -> None:
    """With unit from the user's dots and dashes, the engine reads them back correctly."""
    dash = dot * ratio
    unit = estimate_unit_from_dots_and_dashes([dot] * count, [dash] * count)

    assert decode_events([{"on": True, "ms": dot}], unit) == "E"
    assert decode_events([{"on": True, "ms": dash}], unit) == "T"


def test_dot_dash_unit_puts_dash_threshold_at_midpoint() -> None:
    """Dots of 200 ms and dashes of 600 ms give a 200 ms unit (threshold 400 ms)."""
    unit = estimate_unit_from_dots_and_dashes([180, 220], [550, 650])

    assert unit == 200.0
    assert 2 * unit == (200 + 600) / 2


def test_dot_dash_unit_fixes_slow_users_short_dashes() -> None:
    """A user whose dashes are only 2x their dots no longer reads dashes as dots.

    Dot-only calibration with 150 ms dots gives a 150 ms unit, so a 280 ms dash
    (under the 300 ms threshold) reads as a dot. Dot + dash calibration fixes it.
    """
    dots, dashes = [150.0] * 5, [280.0] * 5
    dash_event = [{"on": True, "ms": 280.0}]

    dot_dash_unit = estimate_unit_from_dots_and_dashes(dots, dashes)

    assert decode_events(dash_event, estimate_unit(dots)) == "E"
    assert decode_events(dash_event, dot_dash_unit) == "T"


@pytest.mark.parametrize(
    ("dots", "dashes", "message"),
    [
        ([], [300.0], "no dot durations"),
        ([100.0], [], "no dash durations"),
        ([100.0, 0.0], [300.0], r"dot duration 0\.0"),
        ([100.0], [300.0, -5.0], r"dash duration -5\.0"),
        ([300.0], [300.0], "must be longer"),
        ([400.0], [300.0], "must be longer"),
    ],
    ids=["no-dots", "no-dashes", "zero-dot", "negative-dash", "equal", "dash-shorter"],
)
def test_dot_dash_unit_rejects_invalid_input(
    dots: list[float], dashes: list[float], message: str
) -> None:
    """Empty lists, non-positive durations, and dashes not longer than dots raise."""
    with pytest.raises(ValueError, match=message):
        estimate_unit_from_dots_and_dashes(dots, dashes)
