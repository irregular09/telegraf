"""Timing thresholds, the shared signal event shape, and unit-time calibration."""

from statistics import median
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
