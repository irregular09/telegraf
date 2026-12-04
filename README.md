---
title: Telegraf
emoji: 📡
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
---
# telegraf
Morse code, resurrected as a voice for people who can only blink. Built with Kiro for Kiroween 2026.

## Development

Requires Python 3.13. Run all commands from the repository root.

Install:

```
pip install -r requirements.txt
pip install -r requirements-dev.txt
```

Run, then open http://localhost:8000:

```
uvicorn app.main:app --app-dir backend --reload
```

Test:

```
pytest -q
```

Lint:

```
ruff check . && ruff format --check .
```

In this version, AI correction uses only the local fallback (no LLM provider yet), and webcam/blink input is not included.
