// Telegraf app: owns all app state and wires the modules together.
// This is the only module with app-wide state (Requirement 17.2).

import * as api from "./api.js";
import { bindSettingsDialog, createMenu, normalizeSettings, SETTINGS_KEY } from "./menu.js";
import { clampScanInterval } from "./phrases.js";
import { createSignalBuilder, MAX_EVENT_MS, MIN_EVENT_MS } from "./signal.js";
import { createSwitchInput } from "./switch-input.js";

const UNIT_KEY = "telegraf.unit";
const CALIBRATION_PRESSES = 5;
const SCAN_INTERVAL_UNITS = 15;
const CLICK_HZ = 1000;
const CLICK_SECONDS = 0.025;
const SYMBOL_GLYPHS = { ".": "•", "-": "—" };

const el = {
  status: document.getElementById("status"),
  calibrateCount: document.getElementById("calibrate-count"),
  lamp: document.getElementById("lamp"),
  symbols: document.getElementById("symbols"),
  rawText: document.getElementById("raw-text"),
  screens: {
    calibrate: document.getElementById("calibrate"),
    signal: document.getElementById("signal"),
    menu: document.getElementById("menu"),
    phrases: document.getElementById("phrases"),
  },
};

/** Parse JSON from localStorage. Malformed JSON is reported and treated as absent. */
function readStored(key) {
  const raw = localStorage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    console.warn(`Ignoring malformed localStorage["${key}"]:`, err.message);
    return null;
  }
}

/** A stored Unit is used only if it is a valid Duration (0 < unit <= 10000). */
function loadUnit() {
  const unit = readStored(UNIT_KEY);
  const valid = typeof unit === "number" && Number.isFinite(unit);
  return valid && unit > 0 && unit <= MAX_EVENT_MS ? unit : null;
}

const state = {
  screen: "calibrate", // "calibrate" | "signal" | "menu" | "phrases"
  unit: null,
  rawText: "",
  // null, a Correction_Result, or {original, corrected: null} when correction failed
  result: null,
  provisional: "", // symbols of the word being signaled
  pendingWords: [], // {symbols} of words sent to /api/decode and not yet decoded
  settings: normalizeSettings(readStored(SETTINGS_KEY)),
  calibrationDurations: [],
  calibrationDownT: null,
  calibrating: false, // true while /api/calibrate is in flight
  decodeChain: Promise.resolve(),
  signalSeq: 0, // bumped on every press while signaling; a stale message end is dropped
};

const switchInput = createSwitchInput();
let signalBuilder = null;
let audioContext = null;

function showStatus(message) {
  el.status.textContent = message;
}

function clearStatus() {
  el.status.textContent = "";
}

function showScreen(name) {
  for (const [key, section] of Object.entries(el.screens)) {
    section.hidden = key !== name;
  }
  state.screen = name;
}

function renderSymbols() {
  if (!state.settings.visualSymbols) {
    el.symbols.textContent = "";
    return;
  }
  const words = [...state.pendingWords.map((w) => w.symbols), state.provisional];
  el.symbols.textContent = words
    .filter((symbols) => symbols.length > 0)
    .map((symbols) => [...symbols].map((s) => SYMBOL_GLYPHS[s]).join(""))
    .join(" / ");
}

function renderRawText() {
  el.rawText.textContent = state.rawText;
}

/** Create or resume the AudioContext; call only inside a switch event (a user gesture). */
function ensureAudio() {
  if (!state.settings.clickSound) return null;
  const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioCtx) {
    showStatus("Click sound is unavailable in this browser");
    return null;
  }
  audioContext ??= new AudioCtx();
  if (audioContext.state === "suspended") {
    audioContext.resume().catch((err) => showStatus(`Click sound failed: ${err.message}`));
  }
  return audioContext;
}

/** A 25 ms square-wave burst at 1 kHz with a fast decay: the sounder click. */
function playClick() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = CLICK_HZ;
  gain.gain.setValueAtTime(0.3, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + CLICK_SECONDS);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + CLICK_SECONDS);
}

function startCalibration() {
  signalBuilder?.reset();
  state.calibrationDurations = [];
  state.calibrationDownT = null;
  el.calibrateCount.textContent = `0 / ${CALIBRATION_PRESSES}`;
  showScreen("calibrate");
}

function startSignaling(unit) {
  state.unit = unit;
  if (signalBuilder) {
    signalBuilder.setUnit(unit);
    signalBuilder.reset();
  } else {
    signalBuilder = createSignalBuilder({ unit, onSymbol, onWord, onMessageEnd });
  }
  state.provisional = "";
  renderSymbols();
  renderRawText();
  showScreen("signal");
}

function handleCalibrationSwitch(event) {
  if (state.calibrating) return; // waiting for /api/calibrate
  if (event.type === "down") {
    playClick();
    state.calibrationDownT = event.t;
    return;
  }
  if (state.calibrationDownT === null) return; // release of a press made elsewhere
  const held = event.t - state.calibrationDownT;
  state.calibrationDownT = null;
  state.calibrationDurations.push(Math.min(MAX_EVENT_MS, Math.max(MIN_EVENT_MS, held)));
  const count = state.calibrationDurations.length;
  el.calibrateCount.textContent = `${count} / ${CALIBRATION_PRESSES}`;
  if (count < CALIBRATION_PRESSES) return;

  state.calibrating = true;
  api
    .calibrate(state.calibrationDurations)
    .then((unit) => {
      localStorage.setItem(UNIT_KEY, JSON.stringify(unit));
      clearStatus();
      startSignaling(unit);
    })
    .catch((err) => {
      console.error("Calibration failed:", err);
      showStatus(`Calibration failed: ${err.message}. Please send 5 dots again.`);
      startCalibration();
    })
    .finally(() => {
      state.calibrating = false;
    });
}

function handleSignalSwitch(event) {
  if (event.type === "down") {
    state.signalSeq += 1;
    playClick();
  } else {
    ensureAudio(); // a release is also a user gesture; it unlocks audio on touch devices
  }
  el.lamp.classList.toggle("is-on", event.type === "down");
  signalBuilder.handle(event);
}

function onSymbol(symbol) {
  state.provisional += symbol;
  renderSymbols();
}

/** Decode one finished word. Words are decoded in order, one request at a time. */
function onWord(events) {
  const word = { symbols: state.provisional };
  const unit = state.unit;
  state.provisional = "";
  state.pendingWords.push(word);
  renderSymbols();
  state.decodeChain = state.decodeChain.then(async () => {
    try {
      const text = await api.decode(events, unit);
      if (text.length > 0) {
        state.rawText = state.rawText ? `${state.rawText} ${text}` : text;
      }
      state.pendingWords = state.pendingWords.filter((w) => w !== word);
      clearStatus();
      renderRawText();
      renderSymbols();
    } catch (err) {
      // The failed word's symbols stay on screen (Requirement 10.5).
      console.error("Decode failed:", err);
      showStatus(`Could not decode the last word: ${err.message}`);
    }
  });
}

/** Scan_Interval: the stored setting, or 15 Units clamped to [1500, 6000] ms. */
function scanIntervalMs() {
  return state.settings.scanIntervalMs ?? clampScanInterval(SCAN_INTERVAL_UNITS * (state.unit ?? 0));
}

/** True when the user is no longer idle on the signal screen since `seq` was read. */
function isStale(seq) {
  return seq !== state.signalSeq || state.screen !== "signal";
}

/**
 * Message_End_Pause: wait for pending decodes, ask for a suggestion, open the menu.
 * If the user starts signaling again meanwhile, the menu is not opened; the next
 * pause corrects the whole message.
 */
async function onMessageEnd() {
  const seq = state.signalSeq;
  await state.decodeChain; // never rejects: onWord handles its own errors
  if (isStale(seq)) return;
  const text = state.rawText;
  if (text.length === 0) {
    state.result = null;
  } else {
    try {
      state.result = await api.correct(text);
      clearStatus();
    } catch (err) {
      // Keep the Raw_Text as the only message (Requirement 11.4).
      console.error("Correction failed:", err);
      showStatus(`Could not get a suggestion: ${err.message}`);
      state.result = { original: text, corrected: null };
    }
    if (isStale(seq)) return;
  }
  menu.open();
}

/** "Clear": drop the message and its symbols and return to signaling. */
function clearMessage() {
  state.rawText = "";
  state.result = null;
  state.pendingWords = [];
  clearStatus();
  startSignaling(state.unit); // resets the builder and provisional symbols, redraws
}

const menu = createMenu({
  getMessage: () => state.result,
  getIntervalMs: scanIntervalMs,
  showScreen,
  showStatus,
  onClear: clearMessage,
  onRecalibrate: startCalibration,
});

bindSettingsDialog({
  getSettings: () => state.settings,
  getIntervalMs: scanIntervalMs,
  onOpen: () => switchInput.setEnabled(false),
  onClose: (settings) => {
    state.settings = settings;
    renderSymbols();
    switchInput.setEnabled(true);
    menu.restart(); // a new Scan_Interval applies immediately
  },
});

switchInput.subscribe((event) => {
  if (state.screen === "calibrate") handleCalibrationSwitch(event);
  else if (state.screen === "signal") handleSignalSwitch(event);
  else if (event.type === "down") menu.select(); // "menu" or "phrases"
});

const storedUnit = loadUnit();
if (storedUnit === null) startCalibration();
else startSignaling(storedUnit);
