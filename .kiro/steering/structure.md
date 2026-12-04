---
inclusion: always
---

# Project Structure

```
telegraf/
├── .kiro/
│   ├── steering/          # Project context (this folder)
│   ├── specs/             # One folder per feature spec
│   └── hooks/             # Agent hooks
├── backend/
│   ├── app/
│   │   ├── main.py        # FastAPI app, routes, static file mount
│   │   ├── models.py      # Pydantic request/response models
│   │   ├── morse/
│   │   │   ├── codebook.py   # Letter <-> Morse table (A-Z, 0-9, basic punctuation)
│   │   │   ├── encoder.py    # text -> Morse string, text -> ideal timings
│   │   │   ├── decoder.py    # timings -> Morse string -> text
│   │   │   └── timing.py     # unit-time estimation and calibration
│   │   └── correction/
│   │       ├── base.py       # Corrector interface + factory
│   │       ├── llm.py        # LLM-backed corrector
│   │       └── fallback.py   # Local dictionary + edit-distance corrector
│   └── tests/
│       ├── test_codebook.py
│       ├── test_encoder_decoder.py   # includes Hypothesis properties
│       ├── test_timing.py
│       ├── test_correction.py
│       └── test_api.py
├── frontend/
│   ├── index.html
│   ├── css/
│   │   └── styles.css
│   └── js/
│       ├── app.js            # Wires modules together, app state
│       ├── switch-input.js   # Single-switch input (keyboard / mouse / touch)
│       ├── blink-input.js    # Webcam blink detection via MediaPipe
│       ├── signal.js         # Turns press/release events into timed signal events
│       ├── gap-meter.js      # Pause meter with "letter" and "word" marks
│       ├── morse-reference.js # A-Z reference card with live prefix hints
│       ├── api.js            # All fetch calls to the backend
│       ├── speech.js         # Text-to-speech
│       ├── menu.js           # Scanning menu, quick-phrase board, settings dialog
│       └── phrases.js        # Quick-phrase board
├── Dockerfile
├── requirements.txt
├── pyproject.toml
├── README.md
└── LICENSE                   # MIT
```

## Conventions
- **Python:** snake_case for files, functions, and variables; PascalCase for classes.
  Type hints on every public function. Docstrings on every public function.
- **JavaScript:** kebab-case file names, camelCase identifiers, ES modules only.
  Each module exports a small, explicit API; no globals except in `app.js`.
- **Both input methods (switch and blink) emit the same event shape**
  (`{type: "down" | "up", t: timestampMs}`) so everything downstream is shared.
- **Frontend talks to the backend only through `api.js`.**
- Keep files small and focused. If a file grows past ~250 lines, propose a split.

## Never
- Never add `.kiro/` (or anything inside it) to `.gitignore`. The hackathon requires it.
- Never commit secrets, `.env` files, or API keys.
