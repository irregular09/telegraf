"""Timing thresholds, the shared signal event shape, and unit-time calibration."""

from statistics import mean, median
from typing import TypedDict

# All thresholds are expressed in units (multiples of the dot duration).
DASH_THRESHOLD: float = 2.0
"""An on-duration greater than this many units is a dash; otherwise a dot."""

LETTER_GAP_THRESHOLD: float = 2.0
"""An off-duration greater than this many units ends the current letter."""

WORD_GAP_THRESHOLD: float = 4.4
"""An off-duration greater than this many units ends the current word."""


class SignalEvent(TypedDict):
    """A signal state (key pressed when ``on`` is True) and its duration in ms."""

    on: bool
    ms: float


def estimate_unit(press_durations: list[float]) -> float:
    """Estimate the unit (dot duration, in ms) from a list of key-press durations.

    Dots (1 unit) dominate the low end of the distribution while dashes (3 units)
    inflate the high end, so the estimate is the median of the durations at or
    below the overall median.

    Args:
        press_durations: Durations of key presses in milliseconds.

    Returns:
        The estimated unit in milliseconds.

    Raises:
        ValueError: if ``press_durations`` is empty.
        ValueError: if any duration is zero or negative; the message names it.
    """
    if not press_durations:
        raise ValueError("Cannot estimate unit: no durations were provided.")
    for duration in press_durations:
        if duration <= 0:
            raise ValueError(
                f"Invalid press duration {duration!r}: durations must be positive."
            )

    overall_median = median(press_durations)
    short_presses = [d for d in press_durations if d <= overall_median]
    return float(median(short_presses))


def _require_positive(durations: list[float], kind: str) -> None:
    """Raise ValueError if ``durations`` is empty or holds a non-positive value."""
    if not durations:
        raise ValueError(f"Cannot estimate unit: no {kind} durations were provided.")
    for duration in durations:
        if duration <= 0:
            raise ValueError(
                f"Invalid {kind} duration {duration!r}: durations must be positive."
            )


def estimate_unit_from_dots_and_dashes(
    dot_durations: list[float], dash_durations: list[float]
) -> float:
    """Estimate the unit (ms) from the user's own dots and dashes.

    The unit is ``(mean_dot + mean_dash) / 4``, so the fixed ``DASH_THRESHOLD`` of
    2 units falls exactly at the midpoint between the user's average dot and
    average dash. The gap thresholds scale with the same unit.

    Args:
        dot_durations: Durations of the user's short presses in milliseconds.
        dash_durations: Durations of the user's long presses in milliseconds.

    Returns:
        The estimated unit in milliseconds.

    Raises:
        ValueError: if either list is empty or holds a zero or negative duration.
        ValueError: if the average dash is not longer than the average dot.
    """
    _require_positive(dot_durations, "dot")
    _require_positive(dash_durations, "dash")
    mean_dot = mean(dot_durations)
    mean_dash = mean(dash_durations)
    if mean_dash <= mean_dot:
        raise ValueError(
            f"Average dash ({mean_dash:.0f} ms) must be longer than "
            f"average dot ({mean_dot:.0f} ms)."
        )
    return float((mean_dot + mean_dash) / 4)
