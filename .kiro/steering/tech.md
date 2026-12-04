---
inclusion: always
---

# Technology Stack

## Overview
A single deployable web app: a Python FastAPI backend that also serves a static
vanilla-JS frontend. No frontend build step.

## Backend
- **Python 3.13**
- **FastAPI** + **Uvicorn** for the HTTP API and static file serving
- **Pydantic v2** for request/response models
- **pytest** + **Hypothesis** for tests (property-based testing is a first-class tool here)
- **ruff** for linting and formatting

## Frontend
- Plain **HTML + CSS + vanilla JavaScript (ES modules)**, no framework, no bundler
- **MediaPipe Tasks Vision (FaceLandmarker)** loaded from CDN for blink detection,
  using the `eyeBlinkLeft` / `eyeBlinkRight` blendshape scores
- **Web Speech API** (`speechSynthesis`) for text-to-speech
- **Web Audio API** for the telegraph "click" feedback sound

## AI correction
- Access the LLM only through the interface in `backend/app/correction/base.py`.
  Never call a provider SDK from anywhere else.
- Provider and model are configured by environment variables
  (`LLM_PROVIDER`, `LLM_MODEL`, plus the provider's API key). Never hard-code keys.
- A deterministic local fallback (dictionary + edit distance, standard library only)
  MUST exist and is used automatically when no provider is configured or a call fails
  or times out (timeout: 4 seconds).

## Architecture decisions (and why)
- **The Morse engine is pure Python with no I/O.** Pure functions are easy to test
  with Hypothesis and impossible to break with network issues.
- **The browser measures timing; the backend decodes.** The frontend records
  on/off durations in milliseconds and sends them to the backend. This keeps the
  decoding logic in one tested place. The frontend may show provisional dots/dashes
  instantly for feedback, but the backend result is authoritative.
- **Webcam processing stays in the browser.** Only numeric durations and decoded text
  ever reach the server (privacy principle).
- **No database.** State lives in the browser session; settings may use localStorage.

## API (initial)
- `POST /api/calibrate` - body: `{durations}` (dots only) or `{dots, dashes}` (ms)
  -> estimated unit time (ms); with dots and dashes, unit = (mean dot + mean dash) / 4
- `POST /api/decode` - body: list of signal events `{on: bool, ms: number}` + unit -> text
- `POST /api/correct` - body: raw text -> `{original, corrected, suggestions, source}`
  where `source` is `"llm"` or `"fallback"`
- `GET /api/health`

## Commands
- Install: `pip install -r requirements.txt`
- Run: `uvicorn app.main:app --app-dir backend --reload`
- Test: `pytest -q`
- Lint: `ruff check . && ruff format --check .`

## Deployment
- Docker image, deployed to a free public host (Render or Hugging Face Spaces).
- The app must work over HTTPS (required for webcam access in browsers).

## Dependency policy
Ask before adding any new dependency. Prefer the standard library.
