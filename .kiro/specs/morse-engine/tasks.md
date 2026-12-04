# Implementation Plan: Morse Engine

## Overview

Implement the pure-Python `backend/app/morse/` package in Python 3.11 with the standard library only. Build bottom-up: codebook and timing first, then the encoder, then the decoder. Tests use pytest and Hypothesis and live in `backend/tests/`. The six Hypothesis property tests required by `testing.md` (text round trip, timing round trip, scale invariance, jitter tolerance, total decoder, calibration within tolerance) are required sub-tasks. The remaining test sub-tasks are optional so the core can ship within the 2-hour budget.

## Tasks

- [x] 1. Implement the codebook
  - [x] 1.1 Create `backend/app/morse/__init__.py` and `codebook.py`
    - Define `CHAR_TO_MORSE` for A-Z, 0-9 and `. , ? ! ' - /`
    - Derive `MORSE_TO_CHAR` by inverting `CHAR_TO_MORSE`
    - Add `char_to_morse` (raises `KeyError` for unsupported characters) and `morse_to_char` (returns `?` for unknown sequences)
    - Add type hints and docstrings
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 8.1_

  - [x] 1.2 Write tests in `backend/tests/test_codebook.py`
    - **Property 1: Reverse lookup is a true inverse**
    - **Validates: Requirements 1.1, 1.2, 1.3**
    - **Property 2: Unknown sequences are reported as absent**
    - **Validates: Requirements 1.4**
    - Add a few known character-to-Morse examples

- [x] 2. Implement timing and calibration
  - [x] 2.1 Create `backend/app/morse/timing.py`
    - Define `DASH_THRESHOLD = 2.0`, `LETTER_GAP_THRESHOLD = 2.0`, `WORD_GAP_THRESHOLD = 4.4`
    - Define the `SignalEvent` TypedDict (`on: bool`, `ms: float`)
    - Implement `estimate_unit`: validate input (`ValueError` for an empty list, with a "no durations" message, and for any duration <= 0, naming it), then return the median of the values at or below the overall median
    - _Requirements: 4.1, 5.1, 7.1, 7.2, 7.3, 7.4, 8.1_

  - [x] 2.2 Write tests in `backend/tests/test_timing.py`
    - **Property 10: Calibration recovers the unit within tolerance**
    - **Validates: Requirements 7.1, 7.2**
    - **Property 11: Calibration rejects invalid input**
    - **Validates: Requirements 7.3, 7.4**
    - Use `@settings(max_examples=200)` on the calibration property

- [x] 3. Implement the encoder
  - [x] 3.1 Create `backend/app/morse/encoder.py`
    - Implement `normalize`
    - Implement `encode_morse` with letters joined by one space and words by ` / `. Raise `ValueError` naming any unsupported non-whitespace character. Return `""` for empty text
    - Implement `encode_timings` with on-durations of 1 and 3 units and off-durations of 1, 3 and 7 units. Emit no trailing off-event. Return `[]` for empty text
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 8.1_

  - [x] 3.2 Write encoder tests in `backend/tests/test_encoder_decoder.py`
    - **Property 3: Normalization is idempotent and whitespace-collapsing**
    - **Validates: Requirements 2.1**
    - Add examples for `ValueError` on an invalid character, empty text returning `""` and `[]`, and no trailing off-event

- [x] 4. Implement the decoder
  - [x] 4.1 Create `backend/app/morse/decoder.py`
    - Implement `decode_morse`, mapping unknown sequences to `?`
    - Implement `decode_events` as the state machine in the design: return `""` for an empty list, clamp unit <= 0 to a small epsilon, classify on-events with `DASH_THRESHOLD`, and handle off-events with the letter and word gap thresholds. Close any open letter at the end
    - Never raise, and use no bare `except`
    - _Requirements: 3.3, 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 8.1, 8.3_

  - [x] 4.2 Write the text round trip test in `backend/tests/test_encoder_decoder.py`
    - **Property 4: Text round trip**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**
    - Add examples: `"... --- ..."` decodes to `"SOS"`, and `"I AM THIRSTY"` round trips

  - [x] 4.3 Write the timing round trip test
    - **Property 5: Timing round trip**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4, 5.6**

  - [x] 4.4 Write the scale invariance test
    - **Property 6: Scale invariance**
    - **Validates: Requirements 5.7**

  - [x] 4.5 Write the jitter tolerance test
    - **Property 7: Jitter tolerance**
    - **Validates: Requirements 5.8**

  - [x] 4.6 Write the total decoder test
    - **Property 8: Total decoder**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4**

  - [x] 4.7 Write the unknown-letter test
    - **Property 9: Unknown letters decode to '?' without crashing**
    - **Validates: Requirements 5.5**

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Quality pass
  - [x] 6.1 Fix lint and format issues
    - Run `ruff check` and `ruff format` on `backend/app/morse/` and `backend/tests/`, then fix any findings
    - Confirm each source file is under 250 lines and has no stub bodies
    - Pin any Hypothesis failures found as `@example`
    - _Requirements: 8.2, 8.3, 8.8, 8.9, 8.10_

## Notes

- The six property tests required by `testing.md` (tasks 2.2, 4.2, 4.3, 4.4, 4.5, 4.6) are required. Task 2.2 also contains Property 11, which is required with it
- Tasks marked with `*` (1.2, 3.2, 4.7) are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests use `@settings(max_examples=200)` (Requirement 8.5)
- Tasks 3.2 and 4.2 to 4.7 share one test file, so they run in separate waves

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "3.1"] },
    { "id": 2, "tasks": ["3.2", "4.1"] },
    { "id": 3, "tasks": ["4.2"] },
    { "id": 4, "tasks": ["4.3"] },
    { "id": 5, "tasks": ["4.4"] },
    { "id": 6, "tasks": ["4.5"] },
    { "id": 7, "tasks": ["4.6"] },
    { "id": 8, "tasks": ["4.7"] },
    { "id": 9, "tasks": ["5"] },
    { "id": 10, "tasks": ["6.1"] }
  ]
}
```
