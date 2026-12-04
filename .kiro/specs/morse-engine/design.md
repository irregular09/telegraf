# Design Document

## Overview

The Morse_Engine is a pure-Python, I/O-free package under `backend/app/morse/` with
four modules: `codebook.py`, `encoder.py`, `decoder.py`, `timing.py`. It has no
dependency on FastAPI, Pydantic, or any network/file access — only the standard
library. Every public function is a pure function: same input always produces the
same output, with no shared mutable state and no side effects. This makes the engine
trivial to unit test and to drive with Hypothesis.

Data flows one way through the package:

```
text ---------> encode_morse ----> Morse_String
text ---------> encode_timings ---> Ideal_Timings (list[SignalEvent])
Signal_Events -> decode_events ----> text
press durations -> estimate_unit --> unit (ms)
Morse_String ---> decode_morse -----> text
```

`codebook.py` is the single source of truth for the character <-> Morse mapping and
is imported by both `encoder.py` and `decoder.py`.

## Architecture

```
backend/app/morse/
├── codebook.py   # CHAR_TO_MORSE, MORSE_TO_CHAR, lookup helpers
├── encoder.py    # normalize, encode_morse, encode_timings
├── decoder.py    # decode_morse, decode_events
└── timing.py     # estimate_unit, threshold constants
```

No new files outside this package are needed. No new dependencies are added; the
engine uses only `typing` and the standard library (`statistics` for calibration).

## Components and Interfaces

### `codebook.py`

```python
CHAR_TO_MORSE: dict[str, str]   # e.g. {"A": ".-", "B": "-...", ...}
MORSE_TO_CHAR: dict[str, str]   # built as the inverse of CHAR_TO_MORSE

def char_to_morse(char: str) -> str:
    """Return the Morse sequence for a single supported character.

    Raises:
        KeyError: if char is not a Supported_Character.
    """

def morse_to_char(sequence: str) -> str:
    """Return the character for a Morse sequence, or '?' if unknown."""
```

`CHAR_TO_MORSE` covers A-Z, 0-9, and `. , ? ! ' - /`. `MORSE_TO_CHAR` is derived once
at module load by inverting `CHAR_TO_MORSE`; since each Morse sequence is unique
(Requirement 1.1), the inversion is lossless (Requirement 1.2, 1.3).
`morse_to_char` performs a `dict.get(sequence, "?")` (Requirement 1.4, 6's total
decoder needs).

### `encoder.py`

```python
def normalize(text: str) -> str:
    """Uppercase text, trim ends, and collapse internal whitespace runs to one space."""

def encode_morse(text: str) -> str:
    """Convert text to a Morse_String ('.'/'-' , letters space-separated,
    words separated by ' / ').

    Raises:
        ValueError: if a non-whitespace character in the normalized text is not
            a Supported_Character. The message names the offending character.
    """

def encode_timings(text: str, unit: float) -> list[SignalEvent]:
    """Convert text to Ideal_Timings at the given unit (ms).

    Ends with an on-event; emits no trailing off-event. Returns [] for text that
    is empty after normalization.
    """
```

`SignalEvent` is a small structure shared by `encoder.py` and `decoder.py` (see Data
Models). `encode_morse` implementation: `normalize` -> split on single space into
words -> split each word into characters -> map each via `char_to_morse` -> join
letters with `" "`, words with `" / "`. Validation (2.2) happens by attempting the
lookup for every non-whitespace character up front, so the error message can name it.

`encode_timings` implementation: normalize, then walk words/letters/symbols emitting
on-events (1 unit per dot, 3 units per dash) interleaved with off-events (1 unit
between symbols in a letter, 3 units between letters, 7 units between words), and
drop the final off-event, matching Requirement 4.4.

### `decoder.py`

```python
def decode_morse(morse: str) -> str:
    """Convert a Morse_String back to text, decoding unknown sequences as '?'."""

def decode_events(events: list[SignalEvent], unit: float) -> str:
    """Convert timed Signal_Events to text, tolerant of irregular timing.

    Never raises: handles empty input, non-positive durations, and non-positive
    unit without exception (Requirement 6).
    """
```

`decode_morse`: split on `" / "` for words, then each word on `" "` for letters, map
each letter through `morse_to_char`, rejoin with spaces.

`decode_events` state machine (Requirement 5, 6):
1. Guard: if `events` is empty, return `""` immediately.
2. Guard: if `unit <= 0`, treat it as a tiny positive epsilon (e.g. `1e-9`) purely to
   avoid division/comparison errors — this keeps the function total without raising,
   and in practice collapses all events to dashes/word-breaks, which is an accepted
   degenerate result since the input itself is invalid.
3. Iterate events in order, tracking the current letter's dot/dash buffer and the
   decoded text so far:
   - On-event: classify as dash if `ms > Dash_Threshold * unit` else dot; append the
     symbol to the current letter buffer. Non-positive `ms` naturally classifies as a
     dot (Requirement 6.2) and contributes no observable timing issue.
   - Off-event: compare `ms` against `Letter_Gap_Threshold * unit` and
     `Word_Gap_Threshold * unit`.
     - `ms > Word_Gap_Threshold * unit`: close the current letter (via
       `morse_to_char`, appending `?` if unknown and non-empty) and append a space
       for the word break.
     - `Letter_Gap_Threshold * unit < ms <= Word_Gap_Threshold * unit`: close the
       current letter only.
     - otherwise: continue the current letter (no boundary).
4. After the loop, close any remaining open letter buffer.

Thresholds (`Dash_Threshold = 2`, `Letter_Gap_Threshold = 2`,
`Word_Gap_Threshold = 4.4`) live in `timing.py` and are imported here so both the
decoder and any tests reference one definition.

### `timing.py`

```python
DASH_THRESHOLD: float = 2.0
LETTER_GAP_THRESHOLD: float = 2.0
WORD_GAP_THRESHOLD: float = 4.4

def estimate_unit(press_durations: list[float]) -> float:
    """Estimate the unit (ms) from a list of key-press durations.

    Raises:
        ValueError: if press_durations is empty.
        ValueError: if any duration is zero or negative; the message names it.
    """
```

`estimate_unit` implementation: validate inputs first (raise on empty list or any
`d <= 0`, naming the bad value). Then estimate the unit from the *shortest* presses,
since dots (1 unit) are expected to dominate the low end of the duration
distribution while dashes (3 units) inflate it. Approach: sort durations, take the
median of the values at or below the overall median (a simple, dependency-free way
to bias toward dot-length presses), and return that as the estimated unit. This is
intentionally simple (standard library `statistics.median`, no clustering library)
to fit the 2-hour budget while satisfying the +/-25% accuracy bound in Requirement
7.2 for dots jittered +/-20% around a true unit.

## Data Models

Plain `TypedDict`s (or small `@dataclass`es — `TypedDict` is chosen here since these
are just wire-shaped dicts with no behavior, matching the `{on, ms}` shape already
used by the frontend) defined once and imported where needed:

```python
from typing import TypedDict

class SignalEvent(TypedDict):
    on: bool
    ms: float
```

No Pydantic models are introduced in this package — Pydantic is reserved for the API
layer (`backend/app/models.py`), keeping `morse/` dependency-free per
Requirement 8.10 and the "pure Python, no I/O" architecture decision in `tech.md`.

## Error Handling

| Condition | Function | Behavior |
|---|---|---|
| Unsupported character in text | `encode_morse` | `ValueError` naming the character |
| Unknown Morse sequence | `morse_to_char`, `decode_morse`, `decode_events` | Returns/outputs `?`, never raises |
| Empty text after normalize | `encode_morse`, `encode_timings` | Returns `""` / `[]` |
| Empty event list | `decode_events` | Returns `""` |
| Non-positive event duration | `decode_events` | Handled, classified as dot / ignored boundary, no exception |
| Non-positive unit | `decode_events` | Clamped internally to a tiny positive epsilon, no exception |
| Empty press-duration list | `estimate_unit` | `ValueError` ("no durations were provided") |
| Non-positive press duration | `estimate_unit` | `ValueError` naming the invalid duration |

No bare `except` or `except Exception` is used anywhere in this package (Requirement
8.3) — these are all input-validation guards and branches, not exception handling.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Reverse lookup is a true inverse

For all Supported_Characters c, looking up `char_to_morse(c)` in the reverse table
(`morse_to_char`) returns c.

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: Unknown sequences are reported as absent

For any dot/dash string that is not a value in `CHAR_TO_MORSE`, `morse_to_char`
returns `?` rather than raising or returning a character.

**Validates: Requirements 1.4**

### Property 3: Normalization is idempotent and whitespace-collapsing

For any text, `normalize(normalize(text)) == normalize(text)`, and `normalize(text)`
contains no leading/trailing whitespace and no run of two or more spaces.

**Validates: Requirements 2.1**

### Property 4: Text round trip

For all text composed only of Supported_Characters and whitespace,
`decode_morse(encode_morse(text)) == normalize(text)`.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

### Property 5: Timing round trip

For all text composed only of Supported_Characters and whitespace and for any unit
between 60 and 1500 ms, `decode_events(encode_timings(text, unit), unit) ==
normalize(text)`.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.6**

### Property 6: Scale invariance

For all text composed only of Supported_Characters and whitespace, for any unit
between 60 and 1500 ms, and for any factor k between 0.5 and 3, multiplying every
event duration and the unit by k does not change the decoded text.

**Validates: Requirements 5.7**

### Property 7: Jitter tolerance

For all text composed only of Supported_Characters and whitespace and for any unit
between 60 and 1500 ms, stretching or shrinking every event duration by up to +/-30%
still decodes to the original normalized text.

**Validates: Requirements 5.8**

### Property 8: Total decoder

For any list of Signal_Events (including the empty list, and including events with
zero or negative `ms`) and any unit (including zero or negative), `decode_events`
returns a string and raises no exception.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property 9: Unknown letters decode to '?' without crashing

For any sequence of on/off events whose on-events form a dot/dash pattern not present
in the Codebook, `decode_events` includes `?` for that letter instead of raising.

**Validates: Requirements 5.5**

### Property 10: Calibration recovers the unit within tolerance

For any true unit u between 60 and 1500 ms and any list of dot-press durations
generated around u with +/-20% jitter, `estimate_unit` returns a value within 25% of
u.

**Validates: Requirements 7.1, 7.2**

### Property 11: Calibration rejects invalid input

For any empty list, `estimate_unit` raises `ValueError`. For any list containing a
zero or negative duration, `estimate_unit` raises `ValueError` naming that value.

**Validates: Requirements 7.3, 7.4**

## Testing Strategy

Per `testing.md`, tests live in `backend/tests/test_codebook.py`,
`test_encoder_decoder.py`, and `test_timing.py`, using `pytest` + `Hypothesis`.

- **Unit tests** (examples, not properties):
  - `test_codebook.py`: a handful of known char -> Morse mappings; unknown sequence
    returns `?`.
  - `test_encoder_decoder.py`: `"... --- ..."` decodes to `"SOS"`; `"I AM THIRSTY"`
    round trips; invalid character raises `ValueError` naming it; empty text returns
    `""` / `[]`.
  - `test_timing.py`: empty list and non-positive duration raise `ValueError` with
    the expected message content.
- **Property tests** (`@settings(max_examples=200)`, tagged per property above):
  Properties 1, 2, 4, 5, 6, 7, 8, 9, 10 each get one Hypothesis test using
  `st.text()` restricted to Supported_Characters + whitespace, `st.floats()` for
  units/durations/factors, and `st.lists()` for event sequences. Property 3
  (normalize idempotence) and Property 11 (calibration rejects invalid input) are
  covered by a mix of property and example tests since parts are boundary checks.
  Minimal failing inputs Hypothesis discovers are pinned with `@example(...)`.
- All six properties required by `testing.md` map onto Properties 4-10 above
  (text round trip, timing round trip, scale invariance, jitter tolerance, total
  decoder, calibration) — no extra property-test infrastructure is introduced.
- Target: full morse test run under 20 seconds (`pytest -q backend/tests`).
