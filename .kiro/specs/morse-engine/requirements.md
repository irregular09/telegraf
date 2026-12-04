# Requirements Document

## Introduction

The Morse_Engine is a pure-Python package in `backend/app/morse/` (no I/O, no new dependencies, Python 3.11). It converts text to Morse code and ideal timings, decodes timed signal events from a human with irregular rhythm back to text, and estimates the unit time from press durations. Modules: `codebook.py`, `encoder.py`, `decoder.py`, `timing.py`. Tests live in `backend/tests/test_codebook.py`, `test_encoder_decoder.py`, and `test_timing.py`. API endpoints are out of scope.

## Glossary

- **Morse_Engine**: The package `backend/app/morse/` as a whole.
- **Codebook**: The module that maps supported characters to Morse sequences and back.
- **Encoder**: The module that converts text to a Morse string or to ideal timings.
- **Decoder**: The module that converts signal events and a unit time to text.
- **Calibrator**: The function `estimate_unit` in `timing.py` that estimates the unit time from press durations.
- **Supported_Character**: One of A-Z, 0-9, or the punctuation characters `.` `,` `?` `!` `'` `-` `/`.
- **Morse_String**: Text made of `.` (dot), `-` (dash), single spaces between letters, and ` / ` between words.
- **Signal_Event**: A pair `{on: bool, ms: number}` giving a signal state (key pressed or released) and its duration in milliseconds.
- **Unit**: The duration in milliseconds of one dot, in the range 60 to 1500 for ideal timings.
- **Ideal_Timings**: The list of Signal_Events for a text, with on-durations of 1 unit (dot) or 3 units (dash), and off-durations of 1 unit (between symbols), 3 units (between letters), or 7 units (between words).
- **normalize**: The function that uppercases text and collapses runs of whitespace into a single space after trimming leading and trailing whitespace.
- **Unknown_Sequence**: A dot/dash sequence not present in the Codebook.
- **Dash_Threshold**: 2 units. An on-duration greater than this is a dash; otherwise a dot.
- **Letter_Gap_Threshold**: 2 units. An off-duration greater than this ends a letter.
- **Word_Gap_Threshold**: 4.4 units. An off-duration greater than this ends a word.

## Requirements

### Requirement 1: Codebook

**User Story:** As a developer, I want a codebook of supported characters, so that encoding and decoding share one source of truth.

#### Acceptance Criteria

1. THE Codebook SHALL map every Supported_Character to a unique Morse sequence of dots and dashes.
2. THE Codebook SHALL provide a reverse lookup from each Morse sequence to its Supported_Character.
3. WHEN a Morse sequence is looked up in the reverse lookup, THE Codebook SHALL return the original Supported_Character for every entry in the forward table.
4. WHEN an Unknown_Sequence is looked up in the reverse lookup, THE Codebook SHALL report that the sequence is absent.

### Requirement 2: Normalization and validation

**User Story:** As a developer, I want text normalized and validated, so that the encoder handles input predictably.

#### Acceptance Criteria

1. WHEN `normalize` receives text, THE Encoder SHALL return the text uppercased with whitespace runs collapsed to one space and leading and trailing whitespace removed.
2. IF the text passed to the Encoder contains a character that is not a Supported_Character and is not whitespace, THEN THE Encoder SHALL raise a ValueError whose message names that character.
3. WHEN the Encoder receives text that is empty after normalization, THE Encoder SHALL return an empty Morse_String and an empty Ideal_Timings list.

### Requirement 3: Text to Morse encoding

**User Story:** As a developer, I want to encode text into a Morse string, so that I can display and test Morse output.

#### Acceptance Criteria

1. WHEN `encode_morse` receives text of Supported_Characters, THE Encoder SHALL return a Morse_String of the normalized text.
2. THE Encoder SHALL separate letters with one space and words with ` / ` in the Morse_String.
3. WHEN `decode_morse` receives a Morse_String, THE Decoder SHALL return the corresponding text, with each Unknown_Sequence decoded as `?`.
4. FOR ALL text of Supported_Characters, THE Morse_Engine SHALL satisfy `decode_morse(encode_morse(text)) == normalize(text)`.

### Requirement 4: Ideal timings

**User Story:** As a developer, I want ideal timings for a text, so that I can test the decoder and drive practice features.

#### Acceptance Criteria

1. WHEN `encode_timings` receives text and a Unit, THE Encoder SHALL return Ideal_Timings for the normalized text.
2. THE Encoder SHALL emit on-durations of 1 Unit for dots and 3 Units for dashes.
3. THE Encoder SHALL emit off-durations of 1 Unit between symbols, 3 Units between letters, and 7 Units between words.
4. THE Encoder SHALL end the Ideal_Timings with an on-event and emit no trailing off-event.

### Requirement 5: Tolerant timing decoder

**User Story:** As a user with irregular rhythm, I want the decoder to tolerate timing variation, so that my messages decode correctly.

#### Acceptance Criteria

1. WHEN `decode_events` receives Signal_Events and a Unit, THE Decoder SHALL classify each on-event as a dash if its duration exceeds the Dash_Threshold and as a dot otherwise.
2. WHEN an off-event duration exceeds the Letter_Gap_Threshold and does not exceed the Word_Gap_Threshold, THE Decoder SHALL end the current letter.
3. WHEN an off-event duration exceeds the Word_Gap_Threshold, THE Decoder SHALL end the current letter and insert a word break.
4. WHEN an off-event duration does not exceed the Letter_Gap_Threshold, THE Decoder SHALL continue the current letter.
5. IF a completed letter is an Unknown_Sequence, THEN THE Decoder SHALL output `?` for that letter.
6. FOR ALL supported text and every Unit from 60 to 1500 ms, THE Decoder SHALL return the original normalized text when given `encode_timings(text, unit)` and the same Unit.
7. FOR ALL supported text and every factor k from 0.5 to 3, THE Decoder SHALL return the same text when every duration and the Unit are multiplied by k.
8. FOR ALL supported text, THE Decoder SHALL return the original normalized text when each duration is stretched or shrunk by a random factor within +/-30%.

### Requirement 6: Total decoder

**User Story:** As a user, I want the decoder to never crash, so that bad input never breaks the app.

#### Acceptance Criteria

1. WHEN `decode_events` receives an empty list, THE Decoder SHALL return an empty string.
2. IF a Signal_Event has a zero or negative duration, THEN THE Decoder SHALL process the event without raising an exception.
3. IF the Unit is zero or negative, THEN THE Decoder SHALL return a string without raising an exception.
4. FOR ALL lists of Signal_Events, THE Decoder SHALL return a string and raise no exception.

### Requirement 7: Unit calibration

**User Story:** As a user, I want the system to learn my speed, so that decoding fits my rhythm.

#### Acceptance Criteria

1. WHEN `estimate_unit` receives a list of press durations in ms, THE Calibrator SHALL return an estimated Unit in ms.
2. FOR ALL true units u and press durations of dots generated around u with +/-20% jitter, THE Calibrator SHALL return a value within 25% of u.
3. IF `estimate_unit` receives an empty list, THEN THE Calibrator SHALL raise a ValueError stating that no durations were provided.
4. IF `estimate_unit` receives a duration that is zero or negative, THEN THE Calibrator SHALL raise a ValueError naming the invalid duration.

### Requirement 8: Quality and testing

**User Story:** As a maintainer, I want the engine tested and clean, so that I can trust it and ship quickly.

#### Acceptance Criteria

1. THE Morse_Engine SHALL include type hints and a docstring on every public function.
2. THE Morse_Engine SHALL keep each source file under 250 lines.
3. THE Morse_Engine SHALL contain no bare `except`, no `except Exception`, and no stub bodies (`pass`, `TODO`, `NotImplementedError`).
4. THE Morse_Engine SHALL include one Hypothesis test for each of the six properties in `testing.md`: text round trip, timing round trip, scale invariance, jitter tolerance, total decoder, and calibration.
5. THE Morse_Engine SHALL apply `@settings(max_examples=200)` to the core Hypothesis properties.
6. THE Morse_Engine SHALL include example tests for `"... --- ..."` decoding to `"SOS"` and for the `"I AM THIRSTY"` round trip.
7. WHEN `pytest -q` runs the morse tests, THE Morse_Engine SHALL complete them in under 20 seconds.
8. WHEN Hypothesis finds a failing input, THE Morse_Engine SHALL retain the minimal failing input as a permanent `@example`.
9. THE Morse_Engine SHALL pass `ruff check` and `ruff format --check`.
10. THE Morse_Engine SHALL use only the standard library, Pydantic v2, pytest, and Hypothesis.
