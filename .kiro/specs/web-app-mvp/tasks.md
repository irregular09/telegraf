# Implementation Plan: Web App MVP

## Overview

Build the MVP in three layers around the unchanged Morse_Engine: the fallback
corrector, the FastAPI endpoints, and the static vanilla-JS frontend. The static mount
is added last, after `frontend/` exists, because `StaticFiles` checks the directory
when the app starts. Python is used for the backend and plain ES-module JavaScript for
the frontend. No file under `backend/app/morse/` or its tests is modified.

## Tasks

- [x] 1. Add dependencies and package markers
  - Create `requirements.txt` with `fastapi`, `uvicorn`, `httpx` (no other new dependencies)
  - Create empty `backend/app/__init__.py` and `backend/app/correction/__init__.py`
  - _Requirements: 17.3, 17.4_

- [x] 2. Implement the fallback corrector
  - [x] 2.1 Create the embedded word list in `backend/app/correction/words.py`
    - `_RAW` triple-quoted string of about 1000 common words plus caregiving words
    - `WORD_LIST` (ordered, unique, uppercase tuple) and `WORD_SET` (frozenset)
    - Must include I, AM, THIRST, THIRSTY, PAIN, NURSE, BATHROOM, BLANKET, MEDICINE
    - _Requirements: 4.6, 5.5_

  - [x] 2.2 Implement `backend/app/correction/base.py`
    - `CorrectionResult` frozen dataclass, `Corrector` protocol, `get_corrector()`
    - Unset or empty `LLM_PROVIDER` returns a cached `FallbackCorrector`; a set value logs a warning and also returns it
    - Import `FallbackCorrector` inside `get_corrector()` to avoid a circular import with `fallback.py`
    - No broad `except`
    - _Requirements: 4.3, 4.4_

  - [x] 2.3 Implement `backend/app/correction/fallback.py`
    - `correct_word`, `suggest`, and `FallbackCorrector.correct` with `difflib`, cutoff 0.75, max 5 suggestions
    - Uppercase, whitespace-split, single-space join; `source="fallback"`; imports `CorrectionResult` from `base.py`
    - _Requirements: 4.5, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

  - [ ]* 2.4 Write example tests in `backend/tests/test_correction.py`
    - `"I AM THIRSRY"` -> `"I AM THIRSTY"`; required words in `WORD_SET`
    - `get_corrector()` returns `FallbackCorrector` with `LLM_PROVIDER` unset
    - `"   "` -> `corrected == ""`, `suggestions == []`; `"THI"` suggests entries starting with `"THI"`
    - _Requirements: 4.4, 5.5, 5.6_

  - [ ]* 2.5 Write property test: corrected text is uppercase and single-spaced
    - **Property 5: Corrected text is uppercase and single-spaced**
    - **Validates: Requirements 5.1**

  - [ ]* 2.6 Write property test: known words are unchanged
    - **Property 6: Known words are unchanged**
    - **Validates: Requirements 5.2**

  - [ ]* 2.7 Write property test: unknown words follow the difflib rule
    - **Property 7: Unknown words follow the difflib rule**
    - **Validates: Requirements 5.3, 5.4**

  - [ ]* 2.8 Write property test: suggestions are bounded, distinct, and relevant
    - **Property 8: Suggestions are bounded, distinct, and relevant**
    - **Validates: Requirements 5.6**

  - [ ]* 2.9 Write property test: correction is deterministic and idempotent
    - **Property 9: Correction is deterministic and idempotent**
    - **Validates: Requirements 5.7**

- [x] 3. Implement the HTTP API
  - [x] 3.1 Create Pydantic models in `backend/app/models.py`
    - `Duration` (strict, finite, 0 < x <= 10000), request/response models, 2000-item and 2000-char limits
    - _Requirements: 2.2, 2.3, 3.3, 3.4, 3.5, 4.2_

  - [x] 3.2 Create API routes in `backend/app/main.py`
    - `GET /api/health`, `POST /api/calibrate`, `POST /api/decode`, `POST /api/correct`
    - Delegate to `estimate_unit`, `decode_events`, and `get_corrector()` using `app.`-prefixed imports
    - No static mount yet (added in 6.1)
    - _Requirements: 1.1, 2.1, 3.1, 3.2, 4.1, 4.3, 17.3_

  - [x] 3.3 Write example tests in `backend/tests/test_api.py`
    - Use a module-level `fastapi.testclient.TestClient(app)`
    - Happy path per endpoint: `GET /api/health` -> `{"status": "ok"}`; calibrate a valid list -> 200 with `unit == estimate_unit(durations)`; ideal timings for `"I AM THIRSTY"` decode to `"I AM THIRSTY"`; correct `"I AM THIRSRY"` -> 200 with `original` echoed, `corrected == "I AM THIRSTY"`, `source == "fallback"`
    - Decode with empty `events` -> `{"text": ""}`
    - Duration rejection (422) for calibrate items, event `ms`, and `unit`: negative ms, zero ms, ms over 10000
    - Non-finite rejection (422): `NaN`, `Infinity`, `-Infinity` sent as a raw JSON body with `content=` and `headers={"content-type": "application/json"}`
    - Size rejection (422): calibrate `[]` and 2001 items; decode 2001 events
    - Decode `on` missing, `"true"`, `1` -> 422
    - Correct `""` and 2001 chars -> 422
    - _Requirements: 1.1, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.5, 17.6_

  - [ ]* 3.4 Write property test: calibrate agrees with the engine
    - **Property 1: Calibrate agrees with the engine**
    - **Validates: Requirements 2.1**

  - [ ]* 3.5 Write property test: decode agrees with the engine
    - **Property 2: Decode agrees with the engine**
    - **Validates: Requirements 3.1, 3.2**

  - [ ]* 3.6 Write property test: non-Duration values are rejected
    - **Property 3: Non-Duration values are rejected**
    - Send `NaN`/`Infinity` as raw JSON bodies
    - **Validates: Requirements 2.3, 3.4**

  - [ ]* 3.7 Write property test: correct echoes the input and reports the fallback source
    - **Property 4: Correct echoes the input and reports the fallback source**
    - **Validates: Requirements 4.1, 4.4, 4.5**

- [x] 4. Checkpoint - Ensure all tests pass
  - Run `pytest -q` and `ruff check . && ruff format --check .`; existing Morse_Engine tests must pass unchanged. Ask the user if questions arise.

- [x] 5. Build the frontend modules
  - [x] 5.1 Create `frontend/index.html` and `frontend/css/styles.css`
    - Sections `#calibrate`, `#signal`, `#menu`, `#phrases`; `#raw-text` with `aria-live="polite"`; `#status` with `role="alert"`; "You typed" / "Suggestion" panel
    - Gear button and `<dialog>` settings panel with `data-no-switch`, number input 1500-6000, two checkboxes
    - Ink/paper/brass palette, body >= 24px, message text >= 48px `system-ui`, targets >= 64px, highlight outline plus "▶", reduced-motion rule
    - _Requirements: 10.4, 12.10, 14.5, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x] 5.2 Create `frontend/js/switch-input.js`
    - `createSwitchInput(target)` -> `{subscribe, setEnabled}`; key and pointer events; single active source; ignore repeat and `[data-no-switch]`; prevent Space scroll
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [x] 5.3 Create `frontend/js/signal.js`
    - `classify`, constants, `createSignalBuilder` with word timer (4.4 Units) and message-end timer (10 Units) started on each `up`, cancelled on `down`
    - _Requirements: 9.2, 10.1_

  - [x] 5.4 Create `frontend/js/api.js`
    - `health`, `calibrate`, `decode`, `correct`; throw `Error` with status on non-2xx
    - _Requirements: 17.1_

  - [x] 5.5 Create `frontend/js/speech.js`
    - `isAvailable()`, `speak(text)` with `cancel()` then `en-US` utterance; throw when unavailable
    - _Requirements: 15.1, 15.2_

  - [x] 5.6 Create `frontend/js/phrases.js`
    - `PHRASES` and `createScanner({getOptions, intervalMs, onHighlight})` with wrap-around
    - _Requirements: 12.1, 13.1_

  - [x] 5.7 Create `frontend/js/app.js`: startup, calibration, and signaling
    - State object; load `telegraf.unit` and `telegraf.settings` (catch `SyntaxError` only)
    - Switch router by screen; 5-press calibration with "N / 5" and error reset
    - Web Audio click on `down`; provisional symbols; `onWord` decode chain appending to Raw_Text, keeping symbols on error
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 9.1, 9.2, 9.3, 9.4, 10.2, 10.3, 10.5, 14.4_

  - [x] 5.8 Extend `frontend/js/app.js`: message end, menu, phrases, settings
    - `onMessageEnd` awaits the decode chain, calls `correct` or opens the empty menu; error path keeps Raw_Text only
    - Menu options with skip rules; speak, clear, quick phrases, recalibrate; Phrase_Board with "Back"
    - Scan_Interval default `clamp(15 * unit, 1500, 6000)`; settings dialog saves to localStorage and disables the switch while open
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.1, 13.2, 13.3, 14.1, 14.2, 14.3_

- [x] 6. Wire the frontend into the backend
  - [x] 6.1 Add the static mount to `backend/app/main.py`
    - `app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True))` registered after the API routes
    - _Requirements: 6.1, 6.2, 6.3_

  - [ ]* 6.2 Write static serving tests in `backend/tests/test_api.py`
    - `GET /` returns 200 HTML containing `aria-live`; `GET /js/app.js` returns 200; `/api/health` still returns JSON
    - _Requirements: 6.1, 6.2, 6.3_

  - [x] 6.3 Add install, run, test, and lint commands to `README.md`
    - Include `uvicorn app.main:app --app-dir backend --reload`
    - _Requirements: 17.5_

- [x] 7. Final checkpoint - Ensure all tests pass
  - Run `pytest -q` and the lint commands. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each property test is tagged `Feature: web-app-mvp, Property N: <title>` and uses `@settings(max_examples=100)`.
- Frontend behavior (Requirements 7 to 16) has no JS test runner; it is checked with the manual checklist in the design's Testing Strategy.
- The Morse_Engine (`backend/app/morse/`) and its tests are not modified (Requirement 17.7).
- Deviation from design: the design shows a module-level `FallbackCorrector` instance in `base.py`; task 2.2 uses a lazy import and cached instance instead, because `fallback.py` imports `CorrectionResult` from `base.py`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3"] },
    { "id": 4, "tasks": ["2.4", "3.2"] },
    { "id": 5, "tasks": ["2.5", "3.3"] },
    { "id": 6, "tasks": ["2.6", "3.4"] },
    { "id": 7, "tasks": ["2.7", "3.5"] },
    { "id": 8, "tasks": ["2.8", "3.6"] },
    { "id": 9, "tasks": ["2.9", "3.7"] },
    { "id": 10, "tasks": ["4"] },
    { "id": 11, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6"] },
    { "id": 12, "tasks": ["5.7"] },
    { "id": 13, "tasks": ["5.8"] },
    { "id": 14, "tasks": ["6.1", "6.3"] },
    { "id": 15, "tasks": ["6.2"] },
    { "id": 16, "tasks": ["7"] }
  ]
}
```
