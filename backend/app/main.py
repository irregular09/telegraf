"""FastAPI application: the Telegraf HTTP API.

The route handlers only validate input (through the Pydantic models) and delegate
to the Morse engine and the corrector factory. No decoding, calibration, or
correction logic lives here.
"""

import math
from dataclasses import asdict
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.correction.base import get_corrector
from app.models import (
    CalibrateRequest,
    CalibrateResponse,
    CorrectRequest,
    CorrectResponse,
    DecodeRequest,
    DecodeResponse,
)
from app.morse.decoder import decode_events
from app.morse.timing import (
    SignalEvent,
    estimate_unit,
    estimate_unit_from_dots_and_dashes,
)

# Resolved from this file (repo_root/backend/app/main.py), not the CWD.
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"

app = FastAPI(title="Telegraf")


def _json_safe(value: Any) -> Any:
    """Return ``value`` with every non-finite float replaced by its string form.

    Strict JSON has no ``NaN`` or ``Infinity``, so a rejected input such as ``NaN``
    cannot be echoed back as a float without breaking response serialization.
    """
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_json_safe(item) for item in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Respond with HTTP 422 and FastAPI's default ``{"detail": [...]}`` body.

    Unlike the default handler, non-finite floats in the error details (for example
    the echoed ``input`` of a rejected ``NaN``) are converted to strings so the
    response is valid JSON instead of a 500 error.
    """
    detail = _json_safe(jsonable_encoder(exc.errors()))
    return JSONResponse(status_code=422, content={"detail": detail})


@app.get("/api/health")
def health() -> dict[str, str]:
    """Report that the server is running."""
    return {"status": "ok"}


@app.post("/api/calibrate")
def calibrate(body: CalibrateRequest) -> CalibrateResponse:
    """Estimate the user's unit time (ms) from dots, or from dots and dashes.

    Responds with HTTP 422 when the dashes are not longer than the dots on average.
    """
    if body.durations is not None:
        return CalibrateResponse(unit=estimate_unit(body.durations))
    try:
        unit = estimate_unit_from_dots_and_dashes(body.dots, body.dashes)
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err)) from err
    return CalibrateResponse(unit=unit)


@app.post("/api/decode")
def decode(body: DecodeRequest) -> DecodeResponse:
    """Decode timed signal events into text using the calibrated unit."""
    events = [SignalEvent(on=event.on, ms=event.ms) for event in body.events]
    return DecodeResponse(text=decode_events(events, body.unit))


@app.post("/api/correct")
def correct(body: CorrectRequest) -> CorrectResponse:
    """Return a correction suggestion for raw decoded text."""
    result = get_corrector().correct(body.text)
    return CorrectResponse(**asdict(result))


# Mounted last: Starlette matches in registration order, so /api/... routes win.
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
