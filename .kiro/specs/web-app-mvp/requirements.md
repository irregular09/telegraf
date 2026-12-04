# Requirements Document

## Introduction

This spec covers the Telegraf web app MVP: a FastAPI backend that exposes the existing
Morse_Engine (`backend/app/morse/`) over HTTP, a local fallback text corrector behind a
corrector interface, and a single-page vanilla-JS frontend served by the same backend.
The user calibrates their timing with five dots, sends Morse with a single switch
(Space, any key, mouse click, or touch), sees the decoded text in large type, reviews
a labeled correction suggestion, and uses a single-switch scanning menu to speak the
message, clear it, open quick phrases, or recalibrate.

Out of scope: webcam blink detection (a future `blink-input.js` will emit the same
Switch_Event shape), any LLM provider (only the fallback corrector is implemented),
the Dockerfile, and any change to the Morse_Engine or its tests. The work is sized to
fit about 1.5 hours.

Decision on empty messages: when the Scanning_Menu opens with no message, the
"Speak suggestion" and "Speak original" options are skipped so an emergency user
reaches "Quick phrases" with fewer presses. "Speak suggestion" is also skipped when
the suggestion equals the original text.

## Glossary

- **Backend**: The FastAPI application in `backend/app/main.py`, started with
  `uvicorn app.main:app --app-dir backend --reload`.
- **Morse_Engine**: The existing pure-Python package `backend/app/morse/`
  (`estimate_unit`, `decode_events`, threshold constants). Not modified by this spec.
- **API_Models**: The Pydantic v2 request and response models in `backend/app/models.py`.
- **Duration**: A number of milliseconds that is finite (not NaN, not infinite),
  greater than 0, and less than or equal to 10000.
- **Signal_Event**: An object `{on: boolean, ms: Duration}` describing one key-down
  period (`on: true`) or one key-up gap (`on: false`).
- **Unit**: The user's calibrated dot length in milliseconds, a Duration.
- **Corrector**: The interface defined in `backend/app/correction/base.py`, together
  with a factory function that returns the active corrector implementation.
- **Fallback_Corrector**: The standard-library corrector in
  `backend/app/correction/fallback.py`, using an embedded Word_List and `difflib`.
- **Word_List**: An embedded list of about 1000 common English words plus caregiving
  words, including at least "THIRSTY", "PAIN", "NURSE", "BATHROOM", "BLANKET", and
  "MEDICINE".
- **Correction_Result**: The JSON object `{original, corrected, suggestions, source}`,
  where `source` is `"llm"` or `"fallback"`.
- **Frontend**: The static single-page app in `frontend/` (HTML, CSS, ES modules),
  served by the Backend at `/`.
- **Switch_Input**: The module `frontend/js/switch-input.js` that turns Space, any
  other key, mouse button, or touch into Switch_Events.
- **Switch_Event**: An object `{type: "down" | "up", t: timestampMs}` emitted by
  Switch_Input (and by any future input module).
- **Signal_Builder**: The module `frontend/js/signal.js` that turns Switch_Events into
  Signal_Events and detects word gaps and message-end pauses.
- **Api_Client**: The module `frontend/js/api.js`, the only Frontend code that calls
  the Backend.
- **Speech**: The module `frontend/js/speech.js` that speaks text with
  `speechSynthesis`.
- **Phrase_Board**: The quick-phrase board in `frontend/js/phrases.js` containing
  "I am thirsty", "I am in pain", "Call the nurse", "Yes", "No", "Thank you", and a
  "Back" option.
- **Scanning_Menu**: The single-switch menu that opens after a message ends, with the
  options "Speak suggestion", "Speak original", "Clear", "Quick phrases", and
  "Recalibrate".
- **Scan_Interval**: The time in milliseconds that each scanning option stays
  highlighted before the highlight moves to the next option.
- **Settings_Panel**: A small caregiver panel, operated by mouse or keyboard, for
  Scan_Interval, click sound on/off, and visual symbol feedback on/off.
- **Word_Gap**: An off period longer than 4.4 Units while signaling.
- **Message_End_Pause**: An off period longer than 10 Units while signaling.
- **Raw_Text**: The text decoded by the Backend from the user's Signal_Events, before
  correction.

## Requirements

### Requirement 1: Health endpoint

**User Story:** As a caregiver, I want to check that the server is running, so that I
know the app is ready before the user starts.

#### Acceptance Criteria

1. WHEN the Backend receives `GET /api/health`, THE Backend SHALL respond with HTTP
   200 and the JSON body `{"status": "ok"}`.

### Requirement 2: Calibration endpoint

**User Story:** As a primary user, I want the app to learn my own dot length, so that I
can signal at my natural speed.

#### Acceptance Criteria

1. WHEN the Backend receives `POST /api/calibrate` with a body `{"durations": [...]}`
   containing between 1 and 2000 Durations, THE Backend SHALL respond with HTTP 200 and
   `{"unit": u}`, where u equals the Morse_Engine `estimate_unit` result for those
   durations.
2. IF a `POST /api/calibrate` body has an empty `durations` list or more than 2000
   items, THEN THE Backend SHALL respond with HTTP 422.
3. IF any item in a `POST /api/calibrate` body is not a Duration, THEN THE Backend
   SHALL respond with HTTP 422.

### Requirement 3: Decode endpoint

**User Story:** As a primary user, I want my timed signals decoded into letters on the
server, so that decoding uses the one tested engine.

#### Acceptance Criteria

1. WHEN the Backend receives `POST /api/decode` with a body
   `{"events": [Signal_Event, ...], "unit": Duration}` containing at most 2000
   Signal_Events, THE Backend SHALL respond with HTTP 200 and `{"text": t}`, where t
   equals the Morse_Engine `decode_events` result for those events and that unit.
2. WHEN the Backend receives `POST /api/decode` with an empty `events` list and a
   valid unit, THE Backend SHALL respond with HTTP 200 and `{"text": ""}`.
3. IF a `POST /api/decode` body contains more than 2000 Signal_Events, THEN THE
   Backend SHALL respond with HTTP 422.
4. IF any Signal_Event `ms` value or the `unit` value in a `POST /api/decode` body is
   not a Duration, THEN THE Backend SHALL respond with HTTP 422.
5. IF a Signal_Event in a `POST /api/decode` body lacks a boolean `on` field, THEN THE
   Backend SHALL respond with HTTP 422.

### Requirement 4: Correction endpoint and corrector interface

**User Story:** As a primary user, I want likely spelling mistakes repaired as a
suggestion, so that a small timing error does not ruin my message.

#### Acceptance Criteria

1. WHEN the Backend receives `POST /api/correct` with a body `{"text": s}` where s has
   1 to 2000 characters, THE Backend SHALL respond with HTTP 200 and a
   Correction_Result whose `original` equals s.
2. IF a `POST /api/correct` body has an empty `text` or a `text` longer than 2000
   characters, THEN THE Backend SHALL respond with HTTP 422.
3. THE Backend SHALL obtain the corrector for `POST /api/correct` only through the
   Corrector factory in `backend/app/correction/base.py`.
4. WHILE no LLM provider is configured, THE Corrector factory SHALL return the
   Fallback_Corrector.
5. WHEN the Fallback_Corrector produces a Correction_Result, THE Fallback_Corrector
   SHALL set `source` to `"fallback"`.
6. THE Fallback_Corrector SHALL use only the Python standard library.

### Requirement 5: Fallback correction behavior

**User Story:** As a primary user, I want the local corrector to fix near-miss words
like "THIRSRY", so that correction works without any network service.

#### Acceptance Criteria

1. WHEN the Fallback_Corrector corrects text, THE Fallback_Corrector SHALL return
   `corrected` in uppercase with words separated by single spaces.
2. WHEN a word of the input text (compared case-insensitively) is in the Word_List,
   THE Fallback_Corrector SHALL keep that word unchanged in `corrected`.
3. WHEN a word of the input text is not in the Word_List and `difflib` finds a
   Word_List entry with similarity ratio at least 0.75, THE Fallback_Corrector SHALL
   replace that word in `corrected` with the closest such entry.
4. WHEN a word of the input text is not in the Word_List and `difflib` finds no
   Word_List entry with similarity ratio at least 0.75, THE Fallback_Corrector SHALL
   keep that word unchanged in `corrected`.
5. WHEN the Fallback_Corrector corrects "I AM THIRSRY", THE Fallback_Corrector SHALL
   return `corrected` equal to "I AM THIRSTY".
6. WHEN the Fallback_Corrector corrects text, THE Fallback_Corrector SHALL return
   `suggestions` as a list of at most 5 distinct uppercase Word_List entries that
   start with or closely match the last word of the input text.
7. WHEN the Fallback_Corrector receives the same input text twice, THE
   Fallback_Corrector SHALL return identical Correction_Results.

### Requirement 6: Static frontend serving

**User Story:** As a caregiver, I want to open one URL to get the whole app, so that
setup is simple.

#### Acceptance Criteria

1. WHEN the Backend receives `GET /`, THE Backend SHALL respond with HTTP 200 and the
   contents of `frontend/index.html`.
2. WHEN the Backend receives a `GET` request for a file path under `frontend/`, THE
   Backend SHALL respond with that file.
3. THE Backend SHALL route every `/api/...` path to the API handlers before the static
   file handler.

### Requirement 7: Switch input

**User Story:** As a primary user, I want any single key, click, or touch to act as my
telegraph key, so that I can use whatever movement I have.

#### Acceptance Criteria

1. WHEN the user presses Space, any other keyboard key, any mouse button, or touches
   the screen, THE Switch_Input SHALL emit one Switch_Event with `type: "down"` and the
   event timestamp in milliseconds.
2. WHEN the user releases the pressed key, mouse button, or touch, THE Switch_Input
   SHALL emit one Switch_Event with `type: "up"` and the event timestamp in
   milliseconds.
3. WHILE a switch press is already down, THE Switch_Input SHALL ignore further press
   events, including keyboard auto-repeat, until the matching release.
4. WHILE the Settings_Panel is open, THE Switch_Input SHALL emit no Switch_Events.
5. THE Switch_Input SHALL expose Switch_Events through a subscription interface that a
   future blink input module can implement with the same Switch_Event shape.

### Requirement 8: Calibration screen

**User Story:** As a primary user, I want to calibrate by sending five dots, so that the
app adapts to my rhythm.

#### Acceptance Criteria

1. WHEN the Frontend loads and no Unit is stored in localStorage, THE Frontend SHALL
   show the calibration screen.
2. WHEN the Frontend loads and a Unit is stored in localStorage, THE Frontend SHALL
   show the main signaling screen using the stored Unit.
3. WHILE the calibration screen is shown, THE Frontend SHALL display the count of dots
   recorded out of 5.
4. WHEN the user completes the fifth press on the calibration screen, THE Frontend
   SHALL send the five press durations to `/api/calibrate` through the Api_Client.
5. WHEN `/api/calibrate` returns a Unit, THE Frontend SHALL store the Unit in
   localStorage and show the main signaling screen.
6. IF the `/api/calibrate` request fails, THEN THE Frontend SHALL show a visible error
   message and restart the 5-dot calibration.

### Requirement 9: Live signaling feedback

**User Story:** As a primary user, I want every press to give immediate sound and visual
feedback, so that I know my signal registered.

#### Acceptance Criteria

1. WHEN a Switch_Event with `type: "down"` occurs on the main signaling screen, THE
   Frontend SHALL play a telegraph click generated with the Web Audio API within 50 ms.
2. WHEN a Switch_Event with `type: "up"` occurs on the main signaling screen, THE
   Frontend SHALL display a provisional dot for an on-duration of at most 2 Units and a
   provisional dash for an on-duration greater than 2 Units, within 100 ms.
3. WHERE click sound is turned off in the Settings_Panel, THE Frontend SHALL play no
   telegraph click.
4. WHERE visual symbol feedback is turned off in the Settings_Panel, THE Frontend
   SHALL display no provisional dots or dashes.

### Requirement 10: Word decoding and display

**User Story:** As a primary user, I want each finished word decoded and shown in very
large text, so that I and my caregiver can read it easily.

#### Acceptance Criteria

1. WHEN an off period on the main signaling screen exceeds one Word_Gap, THE
   Signal_Builder SHALL hand the Signal_Events of the current word, without the
   trailing off period, to the Frontend for decoding.
2. WHEN the Frontend receives a completed word's Signal_Events, THE Frontend SHALL
   send the Signal_Events and the Unit to `/api/decode` through the Api_Client.
3. WHEN `/api/decode` returns text, THE Frontend SHALL append the text to the Raw_Text
   and clear the provisional symbols of that word.
4. THE Frontend SHALL display the Raw_Text at a font size of at least 48px inside a
   region marked `aria-live="polite"`.
5. IF a `/api/decode` request fails, THEN THE Frontend SHALL show a visible error
   message and keep the provisional symbols of that word on screen.

### Requirement 11: Message end and correction display

**User Story:** As a primary user, I want a long pause to finish my message and show the
suggestion next to what I typed, so that I decide what is spoken.

#### Acceptance Criteria

1. WHEN an off period on the main signaling screen exceeds one Message_End_Pause and
   the Raw_Text is not empty, THE Frontend SHALL send the Raw_Text to `/api/correct`
   through the Api_Client.
2. WHEN `/api/correct` returns a Correction_Result, THE Frontend SHALL display the
   `original` text labeled "You typed" and the `corrected` text labeled "Suggestion".
3. WHEN `/api/correct` returns a Correction_Result, THE Frontend SHALL open the
   Scanning_Menu.
4. IF the `/api/correct` request fails, THEN THE Frontend SHALL show a visible error
   message and open the Scanning_Menu with the Raw_Text as the only message.
5. WHEN an off period on the main signaling screen exceeds one Message_End_Pause and
   the Raw_Text is empty, THE Frontend SHALL open the Scanning_Menu without a message.
6. THE Frontend SHALL speak text only when the user selects a speak option or a
   Phrase_Board phrase.

### Requirement 12: Scanning menu

**User Story:** As a primary user, I want menu options highlighted one at a time and
selected by a single press, so that I can act on my message with one switch.

#### Acceptance Criteria

1. WHILE the Scanning_Menu is open, THE Frontend SHALL highlight one available option
   at a time and move the highlight to the next available option after each
   Scan_Interval, wrapping from the last option to the first.
2. WHEN a Switch_Event with `type: "down"` occurs while the Scanning_Menu is open, THE
   Frontend SHALL select the highlighted option.
3. WHEN the user selects "Speak suggestion", THE Speech module SHALL speak the
   `corrected` text.
4. WHEN the user selects "Speak original", THE Speech module SHALL speak the
   `original` text.
5. WHEN the user selects "Clear", THE Frontend SHALL clear the Raw_Text, the
   Correction_Result, and the provisional symbols, close the Scanning_Menu, and return
   to signaling.
6. WHEN the user selects "Quick phrases", THE Frontend SHALL open the Phrase_Board.
7. WHEN the user selects "Recalibrate", THE Frontend SHALL show the calibration
   screen.
8. WHILE the Scanning_Menu has no message, THE Frontend SHALL skip the "Speak
   suggestion" and "Speak original" options during scanning.
9. WHILE the Correction_Result `corrected` text equals the `original` text, THE
   Frontend SHALL skip the "Speak suggestion" option during scanning.
10. THE Frontend SHALL mark the highlighted option with a visible border or icon in
    addition to a color change.

### Requirement 13: Quick phrase board

**User Story:** As a primary user, I want urgent phrases available with one switch, so
that I can ask for help even before typing.

#### Acceptance Criteria

1. WHILE the Phrase_Board is open, THE Frontend SHALL scan the options "I am thirsty",
   "I am in pain", "Call the nurse", "Yes", "No", "Thank you", and "Back" one at a time
   using the Scan_Interval.
2. WHEN the user selects a phrase on the Phrase_Board, THE Speech module SHALL speak
   that phrase.
3. WHEN the user selects "Back" on the Phrase_Board, THE Frontend SHALL return to the
   Scanning_Menu.

### Requirement 14: Scan speed and settings

**User Story:** As a caregiver, I want to adjust scan speed and feedback, so that the
app matches the user's pace and preferences.

#### Acceptance Criteria

1. WHILE no Scan_Interval is stored in localStorage, THE Frontend SHALL use a
   Scan_Interval of 15 Units clamped to the range 1500 ms to 6000 ms.
2. WHEN the caregiver changes the Scan_Interval in the Settings_Panel, THE Frontend
   SHALL store the value in localStorage and use the value for all scanning.
3. WHEN the caregiver toggles click sound or visual symbol feedback in the
   Settings_Panel, THE Frontend SHALL store the setting in localStorage.
4. WHEN the Frontend loads, THE Frontend SHALL apply the settings stored in
   localStorage.
5. THE Settings_Panel SHALL accept Scan_Interval values from 1500 ms to 6000 ms.

### Requirement 15: Text to speech

**User Story:** As a primary user, I want my message read aloud, so that people nearby
hear me.

#### Acceptance Criteria

1. WHEN the Speech module receives text to speak, THE Speech module SHALL cancel any
   ongoing utterance and speak the text with `speechSynthesis` in English.
2. IF `speechSynthesis` is unavailable in the browser, THEN THE Speech module SHALL
   show a visible message stating that speech is unavailable.

### Requirement 16: Accessibility and theme

**User Story:** As a primary user with low vision and limited energy, I want readable,
calm visuals, so that the telegraph theme never gets in my way.

#### Acceptance Criteria

1. THE Frontend SHALL render body text at a font size of at least 24px.
2. THE Frontend SHALL render text with a contrast ratio of at least 4.5:1, and large
   text of at least 3:1, against the text background.
3. THE Frontend SHALL render every clickable or touchable target at least 64px by
   64px.
4. THE Frontend SHALL limit any flashing content to at most 3 flashes per second.
5. WHILE the browser reports `prefers-reduced-motion: reduce`, THE Frontend SHALL
   disable non-essential animation.
6. THE Frontend SHALL use a brass, ink, and paper telegraph-office color palette with
   solid backgrounds behind text and a non-decorative font for message text.

### Requirement 17: Project constraints

**User Story:** As a developer, I want the MVP to follow the project's structure and
honesty rules, so that it is easy to test and extend.

#### Acceptance Criteria

1. THE Frontend SHALL make every Backend request through the Api_Client.
2. THE Frontend SHALL consist of `index.html`, `css/styles.css`, and the ES modules
   `app.js`, `switch-input.js`, `signal.js`, `api.js`, `speech.js`, `phrases.js`, and
   `menu.js` under `frontend/js/`, with globals only in `app.js`.
3. THE Backend SHALL import project modules with `app.`-prefixed imports and be
   runnable with `uvicorn app.main:app --app-dir backend --reload`.
4. THE project SHALL declare `fastapi`, `uvicorn`, and `httpx` in `requirements.txt`
   as the only new dependencies.
5. THE README SHALL document the install, run, test, and lint commands, including the
   `--app-dir backend` run command.
6. THE project SHALL include pytest tests in `backend/tests/test_api.py` and
   `backend/tests/test_correction.py` that assert on response status codes and
   response bodies for every endpoint and for the Fallback_Corrector behavior.
7. THE project SHALL leave the Morse_Engine source files and their existing tests
   unchanged.
