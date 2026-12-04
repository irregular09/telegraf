---
inclusion: fileMatch
fileMatchPattern: ["backend/tests/**/*.py", "backend/app/morse/**/*.py"]
---

# Testing Standards

## Tools
- `pytest` for all tests, `Hypothesis` for property-based tests.
- Run with `pytest -q` from the project root.

## Why property-based testing here
The decoder receives timings from a human with irregular rhythm. Hand-written examples
cover only the cases we think of. Hypothesis generates hundreds of inputs, including
strange ones, and finds the cases we did not think of.

## Required properties for the Morse engine
Each property below must exist as a Hypothesis test and must pass.

1. **Round trip (text):** for any text made of supported characters,
   `decode_morse(encode_morse(text)) == normalize(text)`.
2. **Round trip (timing):** for any supported text and any unit time between 60 and
   1500 ms, decoding the ideal timings from `encode_timings(text, unit)` with that
   same unit returns the original text.
3. **Scale invariance:** multiplying every duration AND the unit by the same factor k
   (0.5 <= k <= 3) does not change the decoded text.
4. **Jitter tolerance:** randomly stretching or shrinking each duration by up to
   +/-30% still decodes to the original text.
5. **Total function:** the decoder never raises on any list of events (including
   empty lists, zero or negative durations, and unknown Morse sequences). Unknown
   sequences decode to `?` instead of crashing.
6. **Calibration recovers the unit:** for dots generated around a true unit u with
   +/-20% jitter, `estimate_unit` returns a value within 25% of u.

## Example-based tests
Also keep a few readable example tests that double as documentation, e.g.
`"... --- ..." -> "SOS"`, `"I AM THIRSTY"` round trip.

## Rules
- Use `@settings(max_examples=200)` for core properties; keep total test time under
  ~20 seconds.
- When Hypothesis finds a failure, keep the minimal failing example as a permanent
  `@example(...)` so the bug can never return.
- Follow the honesty rules in `code-quality.md`: tests assert behavior, never just
  existence.
