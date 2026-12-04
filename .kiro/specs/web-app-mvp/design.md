# Design Document

## Overview

The MVP adds three thin layers around the existing, unchanged Morse_Engine:

1. **HTTP API** (`backend/app/main.py`, `backend/app/models.py`): four endpoints that
   validate input with Pydantic v2 and delegate to `estimate_unit`, `decode_events`,
   and the Corrector factory. No decoding or calibration logic lives in the API layer.
2. **Correction** (`backend/app/correction/`): a `Corrector` protocol and factory in
   `base.py`, a standard-library `FallbackCorrector` in `fallback.py`, and the
   embedded Word_List in `words.py`. No LLM corrector is built in this spec.
3. **Frontend** (`frontend/`): a static single page with six ES modules. The browser
   measures timing, shows provisional symbols, and sends completed words to the
   Backend. The decoded text the Backend returns is authoritative.

The design is sized for about 1.5 hours. It adds no new abstractions beyond what the
requirements name. The only new dependencies are `fastapi`, `uvicorn`, and `httpx`
(Requirement 17.4).

## Architecture

```
Browser                                              Backend (FastAPI)
┌───────────────────────────────────────────┐        ┌──────────────────────────────┐
│ switch-input.js ──Switch_Event──► app.js  │        │ main.py                      │
│                                   │  ▲    │        │  GET  /api/health            │
│        signal.js ◄── down/up ─────┘  │    │        │  POST /api/calibrate ─► morse.timing.estimate_unit
│          │ word events / message end │    │        │  POST /api/decode    ─► morse.decoder.decode_events
│          ▼                           │    │  JSON  │  POST /api/correct   ─► correction.base.get_corrector()
│        api.js ─────────── fetch ─────┼────┼──────► │                              │
│        speech.js, phrases.js ────────┘    │        │  StaticFiles("/") ─► frontend/ (mounted last)
└───────────────────────────────────────────┘        └──────────────────────────────┘
```

### File layout (new or changed files only)

```
backend/app/
├── __init__.py            # new, empty (makes `app` a package for uvicorn --app-dir backend)
├── main.py                # FastAPI app, 4 routes, static mount
├── models.py              # Pydantic request/response models, Duration type
└── correction/
    ├── __init__.py        # new, empty
    ├── base.py            # CorrectionResult, Corrector protocol, get_corrector()
    ├── fallback.py        # FallbackCorrector (difflib)
    └── words.py           # WORD_LIST: embedded ~1000 words (data only)
backend/tests/
├── test_api.py            # TestClient example + Hypothesis tests
└── test_correction.py     # FallbackCorrector example + Hypothesis tests
frontend/
├── index.html
├── css/styles.css
└── js/ app.js, switch-input.js, signal.js, api.js, speech.js, phrases.js, menu.js
requirements.txt           # new: fastapi, uvicorn, httpx
README.md                  # add install/run/test/lint section
```

`words.py` is a data file. It holds the word list as one triple-quoted string split
at import, many words per line, so it stays readable and well under 250 lines. It is
kept separate from `fallback.py` so the logic file stays small. `backend/app/morse/`
and its tests are not touched (Requirement 17.7).

## Components and Interfaces

### `backend/app/models.py`

```python
from typing import Annotated, Literal
from pydantic import BaseModel, Field, StrictBool

MAX_ITEMS = 2000
MAX_TEXT = 2000

Duration = Annotated[
    float,
    Field(gt=0, le=10_000, allow_inf_nan=False, strict=True),
]

class CalibrateRequest(BaseModel):
    durations: Annotated[list[Duration], Field(min_length=1, max_length=MAX_ITEMS)]

class CalibrateResponse(BaseModel):
    unit: float

class SignalEventIn(BaseModel):
    on: StrictBool
    ms: Duration

class DecodeRequest(BaseModel):
    events: Annotated[list[SignalEventIn], Field(max_length=MAX_ITEMS)]
    unit: Duration

class DecodeResponse(BaseModel):
    text: str

class CorrectRequest(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=MAX_TEXT)]

class CorrectResponse(BaseModel):
    original: str
    corrected: str
    suggestions: list[str]
    source: Literal["llm", "fallback"]
```

Validation decisions:
- `strict=True` on `Duration` rejects strings such as `"100"` and booleans. Pydantic v2
  strict floats still accept JSON integers, so `100` is a valid Duration.
- `StrictBool` rejects `"true"`, `1`, and `null` for `on` (Requirement 3.5).
- `allow_inf_nan=False` rejects `NaN` and `Infinity`. Python's `json` parser accepts
  these tokens, so they can reach the model and must be rejected explicitly.
- Every model validation failure returns HTTP 422 through a custom
  `RequestValidationError` handler in `main.py`. It returns FastAPI's usual
  `{"detail": [...]}` body, but converts non-finite floats in the error details
  (such as the echoed `input` of a rejected `NaN`) to strings. The default handler
  would fail to serialize them as strict JSON and respond with HTTP 500.

### `backend/app/main.py`

```python
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"

app = FastAPI(title="Telegraf")

@app.get("/api/health")
def health() -> dict[str, str]: ...            # {"status": "ok"}

@app.post("/api/calibrate")
def calibrate(body: CalibrateRequest) -> CalibrateResponse:
    return CalibrateResponse(unit=estimate_unit(body.durations))

@app.post("/api/decode")
def decode(body: DecodeRequest) -> DecodeResponse:
    events = [{"on": e.on, "ms": e.ms} for e in body.events]
    return DecodeResponse(text=decode_events(events, body.unit))

@app.post("/api/correct")
def correct(body: CorrectRequest) -> CorrectResponse:
    result = get_corrector().correct(body.text)
    return CorrectResponse(**asdict(result))

app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
```

- Imports use the `app.` prefix (`from app.morse.timing import estimate_unit`), so
  `uvicorn app.main:app --app-dir backend --reload` works, and pytest works through
  the existing `pythonpath = ["backend"]` (Requirement 17.3).
- The static mount is registered **after** the API routes. Starlette matches routes
  in order, so `/api/...` always reaches the handlers first (Requirement 6.3).
  `html=True` serves `index.html` at `/` (Requirement 6.1).
- `estimate_unit` cannot raise for validated input, because the model already
  guarantees a non-empty list of positive values. No try/except is used.

### `backend/app/correction/base.py`

```python
@dataclass(frozen=True)
class CorrectionResult:
    original: str
    corrected: str
    suggestions: list[str]
    source: Literal["llm", "fallback"]

class Corrector(Protocol):
    def correct(self, text: str) -> CorrectionResult:
        """Return a correction suggestion for text. Never mutates the input."""

def get_corrector() -> Corrector:
    """Return the active corrector.

    Returns FallbackCorrector when LLM_PROVIDER is unset or empty. No LLM corrector
    exists in this MVP, so a set LLM_PROVIDER logs a warning and also returns
    FallbackCorrector.
    """
```

- A module-level `FallbackCorrector` instance is reused, because it is stateless.
- No broad `except` is added yet. The allowed LLM-fallback catch belongs to the
  future LLM spec, where `llm.py` exists.

### `backend/app/correction/fallback.py`

```python
SIMILARITY_CUTOFF = 0.75
MAX_SUGGESTIONS = 5

class FallbackCorrector:
    def correct(self, text: str) -> CorrectionResult: ...

def correct_word(word: str) -> str: ...        # public for tests
def suggest(last_word: str) -> list[str]: ...  # public for tests
```

Algorithm:
1. `words = text.upper().split()` (any whitespace run splits, ends are trimmed).
2. For each word, apply `correct_word`:
   - if `word in WORD_SET`, keep it (Requirement 5.2);
   - else `matches = difflib.get_close_matches(word, WORD_LIST, n=1, cutoff=0.75)`;
     return `matches[0]` if there is a match, else `word` (Requirements 5.3, 5.4).
3. `corrected = " ".join(corrected_words)` (Requirement 5.1).
4. `suggestions = suggest(words[-1])` if `words` is non-empty, else `[]`:
   - prefix completions: Word_List entries that start with `last_word` and differ
     from it, sorted by `(len, word)`;
   - then close matches: `get_close_matches(last_word, WORD_LIST, n=5, cutoff=0.75)`;
   - de-duplicate in order and take the first 5 (Requirement 5.6).
5. Return `CorrectionResult(original=text, corrected, suggestions, source="fallback")`.

Determinism (Requirement 5.7): `WORD_LIST` is a fixed, ordered tuple, and
`get_close_matches` orders ties by `(score, word)`, so the output depends only on
the input. Worked example: `THIRSRY` scores 0.857 against `THIRSTY` and 0.769
against `THIRST`, so `"I AM THIRSRY"` becomes `"I AM THIRSTY"` (Requirement 5.5).
`I`, `AM`, `THIRSTY`, `THIRST`, and the caregiving words are in `WORD_LIST`.

Whitespace-only input such as `"   "` passes the 1-character minimum. It returns
`corrected = ""` and `suggestions = []`. That is the real result for text with no
words, not a placeholder.

### `backend/app/correction/words.py`

```python
_RAW = """
A ABLE ABOUT ... THIRST THIRSTY PAIN NURSE BATHROOM BLANKET MEDICINE ...
"""
WORD_LIST: tuple[str, ...] = tuple(dict.fromkeys(_RAW.split()))  # ordered, unique, uppercase
WORD_SET: frozenset[str] = frozenset(WORD_LIST)
```

About 1000 common English words plus caregiving vocabulary: WATER, HUNGRY, COLD,
HOT, TIRED, HELP, DOCTOR, PILLOW, TURN, LIGHT, TV, FAMILY, and the required six
words.

### Frontend modules

All modules are ES modules loaded by `<script type="module" src="js/app.js">`. Only
`app.js` holds app-wide state (Requirement 17.2).

**`switch-input.js`**

```js
export function createSwitchInput(target = window) // -> { subscribe(fn) -> unsubscribe, setEnabled(bool) }
```
- Listens to `keydown`/`keyup` and `pointerdown`/`pointerup`/`pointercancel`. Pointer
  events cover the mouse, touch, and pen.
- Each event emits `{type: "down" | "up", t: performance.now()}`.
- Tracks one `activeSource` (`"key:" + code` or `"pointer:" + pointerId`). A press
  while a press is already down is ignored, and so is `event.repeat`. Only the
  release that matches the active source emits `"up"` (Requirement 7.3).
- Ignores events whose target is inside `[data-no-switch]`, which covers the settings
  button and the panel. `setEnabled(false)` is called while the Settings_Panel is
  open (Requirement 7.4).
- Calls `preventDefault()` for Space so the page does not scroll.
- The `subscribe` interface is the contract a future `blink-input.js` implements
  (Requirement 7.5).

**`signal.js`**

```js
export const WORD_GAP_UNITS = 4.4;
export const MESSAGE_END_UNITS = 10;
export const DASH_UNITS = 2;
export function classify(ms, unit)  // -> "." if ms <= 2*unit else "-"
export function createSignalBuilder({ unit, onSymbol, onWord, onMessageEnd })
  // -> { handle(switchEvent), reset(), setUnit(unit) }
```
- `down`: clears timers. If a previous `up` exists in the current word, it pushes
  `{on: false, ms: t - lastUp}`.
- `up`: pushes `{on: true, ms: t - downT}` and calls `onSymbol(classify(...))`. It
  then starts two timers measured from this release: the word timer at
  `4.4 * unit` and the message-end timer at `10 * unit`.
- Word timer: calls `onWord(events)` with the current word's events. The list ends
  with an on-event because the trailing gap is never pushed. The timer then starts a
  new word (Requirement 10.1).
- Message-end timer: calls `onMessageEnd()`.
- Timers derive only from the calibrated Unit (accessibility steering). A `down`
  cancels them, so nothing expires while the user is signaling.

**`api.js`**: `health()`, `calibrate(durations)`, `decode(events, unit)`,
`correct(text)`. Each function posts JSON with `fetch` and throws an `Error` with the
HTTP status on a non-2xx response. These are the only `fetch` calls in the Frontend
(Requirement 17.1).

**`speech.js`**: `isAvailable()` and `speak(text)`. `speak` calls
`speechSynthesis.cancel()`, then speaks a new `SpeechSynthesisUtterance` with
`lang = "en-US"`. When speech is unavailable, it throws `Error("Speech is
unavailable in this browser")`, and `app.js` shows that message
(Requirements 15.1, 15.2).

**`phrases.js`**

```js
export const PHRASES = ["I am thirsty", "I am in pain", "Call the nurse", "Yes", "No", "Thank you"];
export function createScanner({ getOptions, intervalMs, onHighlight })
  // -> { start(), stop(), select() -> option }
```
`createScanner` lives here because the Phrase_Board and the Scanning_Menu share it
and Requirement 17.2 fixes the module list. `getOptions()` is re-evaluated on each
start, so skipped options (Requirements 12.8, 12.9) are filtered before scanning.
The highlight wraps from the last option to the first (Requirement 12.1).

**`menu.js`**: the Scanning_Menu, the Phrase_Board, and the Settings_Panel. It was
split out of `app.js` to keep both files near 250 lines. It owns the DOM of
`#correction`, `#menu-options`, `#phrase-options`, and the settings dialog. It reads
app state only through getters, reports actions through callbacks, and makes no
Backend calls.

```js
export const SETTINGS_KEY = "telegraf.settings";
export function normalizeSettings(stored) // -> {scanIntervalMs: number | null, clickSound, visualSymbols}
export function createMenu({ getMessage, getIntervalMs, showScreen, showStatus, onClear, onRecalibrate })
  // -> { open(), select(), restart() }
export function bindSettingsDialog({ getSettings, getIntervalMs, onOpen, onClose })
```
- `getMessage()` returns `null` (no message) or `{original, corrected}`. `corrected`
  is `null` when `/api/correct` failed; then the suggestion row is hidden and only
  "Speak original" is offered.
- `open()` renders "You typed" and "Suggestion", shows the menu, and starts scanning.
  `select()` runs the highlighted option of the board that is scanning. `restart()`
  restarts that board, so a new Scan_Interval applies at once.
- Options render as `<li class="option">`; the highlighted one gets `is-highlighted`.
- Speaking catches only the speech-unavailable error from `speech.js` and shows its
  message through `showStatus`.
- The dialog stores the Scan_Interval only when the caregiver changed the shown
  value, so an untouched value keeps following the Unit. Closing by "Done" or by
  Escape saves to `localStorage["telegraf.settings"]` and calls `onClose`.

**`app.js`**: owns the state and wires the modules together:

```js
state = {
  screen: "calibrate" | "signal" | "menu" | "phrases",
  unit, rawText, result /* Correction_Result | null */, provisional /* string */,
  settings: { scanIntervalMs, clickSound, visualSymbols },
  calibrationDurations: [], decodeChain: Promise.resolve(),
}
```
- **Startup**: reads `localStorage["telegraf.unit"]` and `telegraf.settings`. If a
  Unit is stored, it shows the signal screen; otherwise it shows calibration
  (Requirements 8.1, 8.2, 14.4).
- **Routing**: a single switch subscriber dispatches on `state.screen`:
  - `calibrate`: records the on-duration of each press, updates "N / 5", and on the
    fifth `up` calls `api.calibrate`. On success it stores the Unit and switches to
    the signal screen. On failure it shows the error and resets the count to 0
    (Requirements 8.3 to 8.6).
  - `signal`: on `down`, plays a click if enabled; then forwards the event to the
    signal builder.
  - `menu` / `phrases`: on `down`, calls `scanner.select()`.
- **onWord**: chains onto `decodeChain`: `api.decode(events, unit)`. The result is
  appended to `rawText` with a single space, and the word's provisional symbols are
  cleared. On error, it shows the message and keeps the symbols (Requirement 10.5).
- **onMessageEnd**: awaits `decodeChain`, so a pending word decode is never lost.
  - If `rawText` is empty, it opens the menu without a message (Requirement 11.5).
  - Otherwise it calls `api.correct(rawText)`. It shows "You typed" and "Suggestion",
    then opens the menu. On error, it shows the message and opens the menu with
    `result = {original: rawText, corrected: rawText}`, so only "Speak original"
    appears (Requirements 11.1 to 11.4).
- **Menu options**, filtered by `getOptions`:
  - "Speak suggestion" needs a message and `corrected !== original`.
  - "Speak original" needs a message.
  - "Clear", "Quick phrases", and "Recalibrate" are always present.
  - Speaking keeps the menu open and restarts scanning.
  - "Clear" resets the text and returns to the signal screen.
  - "Recalibrate" clears the calibration count and shows the calibration screen.
- **Phrase_Board options**: the six `PHRASES` plus "Back", which returns to the menu.
- **Speech**: called only from these menu and phrase selections (Requirement 11.6).
- **Click sound**: a lazily created `AudioContext` plays a 25 ms square-wave burst at
  1 kHz with a fast gain decay. The context is created and resumed on the first
  `down`, which counts as a user gesture, so playback starts well under 50 ms
  (Requirement 9.1).
- **Scan_Interval**: the stored value, or `clamp(15 * unit, 1500, 6000)` when no
  value is stored (Requirement 14.1).

**Settings_Panel** (inside `index.html`, driven by `menu.js`, wired in `app.js`):
- A gear `<button data-no-switch>` (64×64 px) opens a `<dialog data-no-switch>`.
- The dialog holds `<input type="number" min="1500" max="6000" step="100">` for the
  Scan_Interval and two checkboxes: click sound and visual symbols.
- On change, values are clamped and saved to `localStorage["telegraf.settings"]`
  (Requirements 14.2, 14.3, 14.5).
- Opening the dialog calls `switchInput.setEnabled(false)`; closing it re-enables the
  switch.

**`index.html` / `styles.css`**:
- Sections `#calibrate`, `#signal`, `#menu`, `#phrases`, with only one visible at a
  time.
- `#raw-text` has `aria-live="polite"` and a font size of at least 48px
  (Requirement 10.4).
- `#status` has `role="alert"` and shows errors.
- The correction panel shows the "You typed" and "Suggestion" labels.
- Palette: ink `#1b1b1b` on paper `#f4ecd8`, which has a contrast ratio above 15:1;
  brass `#8a6a1f` is used for borders and accents only.
- Message text uses `system-ui, sans-serif`, and body text is at least 24px.
- All buttons and options have a `min-width` and `min-height` of 64px.
- The highlighted option gets `outline: 6px solid` plus a "▶" prefix, so the
  highlight never relies on color alone (Requirement 12.10).
- The signal lamp only changes on switch presses, so the app produces no automatic
  flashing (Requirement 16.4).
- `@media (prefers-reduced-motion: reduce)` disables transitions (Requirement 16.5).

## Data Models

| Name | Shape | Where |
|---|---|---|
| Duration | finite float, 0 < x ≤ 10000, strict (no strings or booleans) | `models.py` |
| Signal_Event (wire) | `{on: bool, ms: Duration}` | `SignalEventIn`; converted to the engine's `SignalEvent` TypedDict |
| Switch_Event | `{type: "down" \| "up", t: number}` | `switch-input.js` |
| CorrectionResult | `original, corrected, suggestions, source` | `base.py` (dataclass) and `CorrectResponse` (wire) |
| Settings | `{scanIntervalMs, clickSound, visualSymbols}` | `localStorage["telegraf.settings"]` (JSON) |
| Unit | number (ms) | `localStorage["telegraf.unit"]` |

## Error Handling

| Condition | Where | Behavior |
|---|---|---|
| Body fails validation (size, Duration, `on`, text length) | Pydantic + custom `RequestValidationError` handler in `main.py` | HTTP 422 with a `{"detail": [...]}` body; non-finite floats in the details are converted to strings |
| `LLM_PROVIDER` set but no LLM corrector exists | `get_corrector` | Logs a warning and returns the fallback; `source` is `"fallback"` |
| `fetch` network error or non-2xx response | `api.js` | Throws `Error`; `app.js` shows the message in `#status` |
| Calibrate fails | `app.js` | Shows the error and restarts the 5-dot count |
| Decode fails | `app.js` | Shows the error and keeps the provisional symbols |
| Correct fails | `app.js` | Shows the error and opens the menu with the Raw_Text only |
| `speechSynthesis` missing | `speech.js` | Throws; `app.js` shows "Speech is unavailable in this browser" |
| Malformed `localStorage` JSON | `app.js` | Catches `SyntaxError` only, then uses defaults |

No bare `except` or `except Exception` is added (code-quality steering).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection on the prework merged several criteria into single properties:
- Validation of `durations`, event `ms`, and `unit` (2.3, 3.4) is one property.
- The keep and replace rules (5.3, 5.4) form one oracle property.
- Determinism (5.7) is folded into the idempotence property.
- `original` echo and `source` (4.1, 4.5) form one property.

The frontend criteria (7 to 16) have no JS test runner, and adding one would be a new
dependency. They are covered by the manual checklist in the Testing Strategy.

### Property 1: Calibrate agrees with the engine

For any list of 1 to 50 Durations, `POST /api/calibrate` returns HTTP 200 and
`unit == estimate_unit(durations)`.

**Validates: Requirements 2.1**

### Property 2: Decode agrees with the engine

For any list of 0 to 50 valid Signal_Events and any valid Unit, `POST /api/decode`
returns HTTP 200 and `text == decode_events(events, unit)`.

**Validates: Requirements 3.1, 3.2**

### Property 3: Non-Duration values are rejected

For any otherwise-valid calibrate or decode body in which one duration is replaced by
a non-Duration, the endpoint returns HTTP 422. The duration can be a calibrate item,
an event `ms`, or the `unit`. Non-Duration values include x ≤ 0, x > 10000, `NaN`,
`Infinity`, `-Infinity`, a numeric string, `true`, or `null`.

**Validates: Requirements 2.3, 3.4**

### Property 4: Correct echoes the input and reports the fallback source

For any text of 1 to 2000 characters, `POST /api/correct` returns HTTP 200 with
`original == text` and `source == "fallback"` while `LLM_PROVIDER` is unset.

**Validates: Requirements 4.1, 4.4, 4.5**

### Property 5: Corrected text is uppercase and single-spaced

For any text, `FallbackCorrector().correct(text).corrected` equals its own
`.upper()`, has no leading or trailing whitespace, and contains no whitespace other
than single spaces between words. Its word count equals the input's word count.

**Validates: Requirements 5.1**

### Property 6: Known words are unchanged

For any list of Word_List entries, each in random letter case and joined by random
whitespace runs, `corrected` equals the uppercase entries joined by single spaces.

**Validates: Requirements 5.2**

### Property 7: Unknown words follow the difflib rule

For any word not in the Word_List, `correct_word(word)` equals the first
`difflib.get_close_matches(word, WORD_LIST, n=1, cutoff=0.75)` result when one
exists, and otherwise equals `word`.

**Validates: Requirements 5.3, 5.4**

### Property 8: Suggestions are bounded, distinct, and relevant

For any text with at least one word, `suggestions` has at most 5 entries, all
distinct, all uppercase, and all in the Word_List. Each entry either starts with the
last word or has a `difflib.SequenceMatcher` ratio of at least 0.75 against it.

**Validates: Requirements 5.6**

### Property 9: Correction is deterministic and idempotent

For any text, two calls to `correct(text)` return equal results. Also,
`correct(correct(text).corrected).corrected == correct(text).corrected`.

**Validates: Requirements 5.7**

## Testing Strategy

Run `pytest -q` from the project root. The existing `pythonpath = ["backend"]` makes
`from app.main import app` work. Tests use `fastapi.testclient.TestClient`, which is
backed by `httpx`.

**Property tests** (Hypothesis, one test per property):
- Every test is tagged in its docstring with
  `Feature: web-app-mvp, Property N: <title>`.
- Every test uses `@settings(max_examples=100)`.
- Any minimal failing input Hypothesis finds is pinned with `@example`.
- Properties 1 to 4 go in `test_api.py`, through a module-level `TestClient(app)`.
- Properties 5 to 9 go in `test_correction.py` and call `FallbackCorrector`
  directly.

Generators:
- Durations: `st.floats(min_value=0, max_value=10_000, exclude_min=True,
  allow_nan=False, allow_infinity=False)`.
- Events: `st.builds(dict, on=st.booleans(), ms=durations)`.
- Correction text: words drawn from a mix of `st.sampled_from(WORD_LIST)` and
  `st.text(alphabet=ascii_letters, min_size=1, max_size=10)`, with at most 8 words
  per text. The cap keeps `difflib` time low and the whole suite under about 20
  seconds.
- Property 3, `NaN`/`Infinity` cases: these JSON tokens are sent as a raw body with
  `content=` and `headers={"content-type": "application/json"}`, because the client's
  JSON encoder may refuse non-finite floats.
- Property 4: uses `monkeypatch.delenv("LLM_PROVIDER", raising=False)`.

**Example tests**:
- `test_api.py`:
  - `/api/health` returns `{"status": "ok"}`.
  - Calibrate with `[]` and with 2001 items returns 422.
  - Decode with 2001 events returns 422.
  - Decode with an empty `events` list returns `{"text": ""}`.
  - Decode returns 422 when `on` is missing, `"true"`, or `1`.
  - The ideal timings for `"I AM THIRSTY"` decode to `"I AM THIRSTY"`.
  - Correct with `""` and with 2001 characters returns 422.
  - `GET /` returns 200 HTML containing `aria-live`.
  - `GET /js/app.js` returns 200.
  - `/api/health` still returns JSON with the static mount active.
- `test_correction.py`:
  - `"I AM THIRSRY"` becomes `"I AM THIRSTY"`.
  - The required caregiving words are in `WORD_SET`.
  - `get_corrector()` returns a `FallbackCorrector` when `LLM_PROVIDER` is unset.
  - `"   "` gives `corrected == ""` and `suggestions == []`.
  - `"THI"` suggests entries starting with `"THI"`.

**Manual frontend checklist**: run `uvicorn app.main:app --app-dir backend --reload`
and check in Chrome:
1. Calibrate: tap Space 5 times. The count goes 1/5 to 5/5, then the signal screen
   appears.
2. A reload skips calibration.
3. Key, mouse, and touch presses each click and show a dot or dash. Holding a key
   gives one symbol only.
4. Send `I AM THIRSRY`. Each word appears in large text after the word pause. After
   the long pause, "You typed" and "Suggestion" appear and the menu scans.
5. Select "Speak suggestion" and hear "I AM THIRSTY". Nothing is spoken before that
   selection.
6. On an empty message, the menu starts at "Clear".
7. Quick phrases: select "Call the nurse", then "Back".
8. In Settings, change the scan speed and toggle sound and symbols. Switch presses
   are ignored while the panel is open, and the settings persist after a reload.
9. Stop the server. Decode and correct errors are visible, and the menu still opens.
10. Check contrast with the DevTools contrast checker, check that targets are at
    least 64 px, and turn on reduced motion to confirm transitions stop.

The existing Morse_Engine tests must still pass unchanged (Requirement 17.7).
