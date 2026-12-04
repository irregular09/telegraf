"""Tests for unit-time calibration in ``app.morse.timing``."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.morse.timing import estimate_unit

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
