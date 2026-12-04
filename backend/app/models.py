"""Pydantic request and response models for the Telegraf HTTP API."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictBool

MAX_ITEMS = 2000
MAX_TEXT = 2000

# A finite number of milliseconds, 0 < x <= 10000. Strict mode rejects numeric
# strings and booleans; JSON integers are still accepted as floats.
Duration = Annotated[
    float,
    Field(gt=0, le=10_000, allow_inf_nan=False, strict=True),
]


class CalibrateRequest(BaseModel):
    """Body of POST /api/calibrate: the user's press durations in ms."""

    durations: Annotated[list[Duration], Field(min_length=1, max_length=MAX_ITEMS)]


class CalibrateResponse(BaseModel):
    """Response of POST /api/calibrate: the estimated unit time in ms."""

    unit: float


class SignalEventIn(BaseModel):
    """One on (key down) or off (key up) period on the wire."""

    on: StrictBool
    ms: Duration


class DecodeRequest(BaseModel):
    """Body of POST /api/decode: timed signal events and the calibrated unit."""

    events: Annotated[list[SignalEventIn], Field(max_length=MAX_ITEMS)]
    unit: Duration


class DecodeResponse(BaseModel):
    """Response of POST /api/decode: the decoded text."""

    text: str


class CorrectRequest(BaseModel):
    """Body of POST /api/correct: raw decoded text to correct."""

    text: Annotated[str, Field(min_length=1, max_length=MAX_TEXT)]


class CorrectResponse(BaseModel):
    """Response of POST /api/correct: a Correction_Result."""

    original: str
    corrected: str
    suggestions: list[str]
    source: Literal["llm", "fallback"]
