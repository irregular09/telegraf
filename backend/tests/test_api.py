"""Example tests for the Telegraf HTTP API in ``app.main``."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.morse.encoder import encode_timings
from app.morse.timing import estimate_unit, estimate_unit_from_dots_and_dashes

client = TestClient(app)

JSON_HEADERS = {"content-type": "application/json"}
VALID_UNIT = 100.0
INVALID_DURATIONS = [-1.0, 0.0, 10_000.5]
NON_FINITE_TOKENS = ["NaN", "Infinity", "-Infinity"]


def _decode_body(ms: float = VALID_UNIT, unit: float = VALID_UNIT) -> dict:
    """Return a decode body with one on-event of ``ms`` and the given ``unit``."""
    return {"events": [{"on": True, "ms": ms}], "unit": unit}


# --- Happy paths -------------------------------------------------------------


def test_health_returns_ok() -> None:
    """**Validates: Requirements 1.1**"""
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_calibrate_returns_engine_estimate() -> None:
    """**Validates: Requirements 2.1**"""
    durations = [110, 95.5, 102, 130, 88]

    response = client.post("/api/calibrate", json={"durations": durations})

    assert response.status_code == 200
    assert response.json() == {"unit": estimate_unit(durations)}


def test_calibrate_with_dots_and_dashes_returns_engine_estimate() -> None:
    """Dot + dash calibration uses estimate_unit_from_dots_and_dashes."""
    dots = [140, 160, 150, 155, 145]
    dashes = [420, 480, 450, 300, 600]

    response = client.post("/api/calibrate", json={"dots": dots, "dashes": dashes})

    assert response.status_code == 200
    assert response.json() == {"unit": estimate_unit_from_dots_and_dashes(dots, dashes)}
    assert response.json() == {"unit": 150.0}


@pytest.mark.parametrize(
    "body",
    [
        {"dots": [100]},
        {"dashes": [300]},
        {"durations": [100], "dots": [100], "dashes": [300]},
        {"dots": [], "dashes": [300]},
        {"dots": [100], "dashes": [300] * 2001},
        {"dots": [100], "dashes": [300, -1]},
        {"dots": [300, 300], "dashes": [200, 250]},
        {},
    ],
    ids=[
        "dots-only",
        "dashes-only",
        "both-forms",
        "empty-dots",
        "too-many-dashes",
        "negative-dash",
        "dashes-not-longer",
        "empty-body",
    ],
)
def test_calibrate_rejects_bad_dot_dash_body(body: dict) -> None:
    """Malformed or inconsistent dot + dash bodies get HTTP 422 with a reason."""
    response = client.post("/api/calibrate", json=body)

    assert response.status_code == 422
    assert response.json()["detail"]


def test_decode_ideal_timings_of_demo_sentence() -> None:
    """**Validates: Requirements 3.1**"""
    events = encode_timings("I AM THIRSTY", VALID_UNIT)

    response = client.post("/api/decode", json={"events": events, "unit": VALID_UNIT})

    assert response.status_code == 200
    assert response.json() == {"text": "I AM THIRSTY"}


def test_decode_empty_events_returns_empty_text() -> None:
    """**Validates: Requirements 3.2**"""
    response = client.post("/api/decode", json={"events": [], "unit": VALID_UNIT})

    assert response.status_code == 200
    assert response.json() == {"text": ""}


def test_correct_repairs_demo_sentence_with_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**Validates: Requirements 4.1, 4.5**"""
    monkeypatch.delenv("LLM_PROVIDER", raising=False)

    response = client.post("/api/correct", json={"text": "I AM THIRSRY"})

    assert response.status_code == 200
    body = response.json()
    assert body["original"] == "I AM THIRSRY"
    assert body["corrected"] == "I AM THIRSTY"
    assert body["source"] == "fallback"
    assert isinstance(body["suggestions"], list)


# --- Duration rejection ------------------------------------------------------


@pytest.mark.parametrize("value", INVALID_DURATIONS)
def test_calibrate_rejects_out_of_range_duration(value: float) -> None:
    """**Validates: Requirements 2.3**"""
    response = client.post("/api/calibrate", json={"durations": [100, value, 100]})

    assert response.status_code == 422


@pytest.mark.parametrize("value", INVALID_DURATIONS)
def test_decode_rejects_out_of_range_event_ms(value: float) -> None:
    """**Validates: Requirements 3.4**"""
    response = client.post("/api/decode", json=_decode_body(ms=value))

    assert response.status_code == 422


@pytest.mark.parametrize("value", INVALID_DURATIONS)
def test_decode_rejects_out_of_range_unit(value: float) -> None:
    """**Validates: Requirements 3.4**"""
    response = client.post("/api/decode", json=_decode_body(unit=value))

    assert response.status_code == 422


@pytest.mark.parametrize("token", NON_FINITE_TOKENS)
@pytest.mark.parametrize(
    ("path", "template"),
    [
        ("/api/calibrate", '{"durations": [100, %s]}'),
        ("/api/decode", '{"events": [{"on": true, "ms": %s}], "unit": 100}'),
        ("/api/decode", '{"events": [{"on": true, "ms": 100}], "unit": %s}'),
    ],
    ids=["calibrate-item", "decode-event-ms", "decode-unit"],
)
def test_rejects_non_finite_duration(path: str, template: str, token: str) -> None:
    """**Validates: Requirements 2.3, 3.4**"""
    response = client.post(path, content=template % token, headers=JSON_HEADERS)

    assert response.status_code == 422


# --- Size rejection ----------------------------------------------------------


@pytest.mark.parametrize("count", [0, 2001], ids=["empty", "too-many"])
def test_calibrate_rejects_bad_list_size(count: int) -> None:
    """**Validates: Requirements 2.2**"""
    response = client.post("/api/calibrate", json={"durations": [100] * count})

    assert response.status_code == 422


def test_decode_rejects_too_many_events() -> None:
    """**Validates: Requirements 3.3**"""
    events = [{"on": True, "ms": 100}] * 2001

    response = client.post("/api/decode", json={"events": events, "unit": VALID_UNIT})

    assert response.status_code == 422


# --- Decode `on` field -------------------------------------------------------


@pytest.mark.parametrize(
    "event",
    [{"ms": 100}, {"on": "true", "ms": 100}, {"on": 1, "ms": 100}],
    ids=["missing", "string-true", "int-one"],
)
def test_decode_rejects_non_boolean_on(event: dict) -> None:
    """**Validates: Requirements 3.5**"""
    response = client.post("/api/decode", json={"events": [event], "unit": VALID_UNIT})

    assert response.status_code == 422


# --- Correct text length -----------------------------------------------------


@pytest.mark.parametrize("text", ["", "A" * 2001], ids=["empty", "too-long"])
def test_correct_rejects_bad_text_length(text: str) -> None:
    """**Validates: Requirements 4.2**"""
    response = client.post("/api/correct", json={"text": text})

    assert response.status_code == 422
