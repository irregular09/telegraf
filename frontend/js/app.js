// Telegraf app: owns all app state and wires the modules together.
// This is the only module with app-wide state (Requirement 17.2).

import * as api from "./api.js";
import { createGapMeter } from "./gap-meter.js";
import { bindSettingsDialog, createMenu, normalizeSettings, SETTINGS_KEY } from "./menu.js";
import { createMorseReference } from "./morse-reference.js";
import { clampScanInterval } from "./phrases.js";
import { createSignalBuilder, MAX_EVENT_MS, MIN_EVENT_MS } from "./signal.js";
import { createSwitchInput } from "./switch-input.js";

const UNIT_KEY = "telegraf.unit";
const CALIBRATION_PRESSES = 5;
const SCAN_INTERVAL_UNITS = 15;
const CLICK_HZ = 1000;
const CLICK_SECONDS = 0.025;
const SYMBOL_GLYPHS = { ".": "•", "-": "—", " ": " " };
const PENDING_LETTER = "…";
const CALIBRATION_TEXT = {
  dots: "Send 5 short dots at your natural speed. Use any key, a click, or a tap.",
  dashes: "Now send 5 long dashes. Hold each press about three times as long as a dot.",
};

const el = {
  status: document.getElementById("status"),
  calibrateInstruction: document.getElementById("calibrate-instruction"),
  calibrateKind: document.getElementById("calibrate-kind"),
  calibrateCount: document.getElementById("calibrate-count"),
  lamp: document.getElementById("lamp"),
  symbols: document.getElementById("symbols"),
  letters: document.getElementById("letters"),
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
  provisional: "", // symbols of the word being signaled, a space after each letter
  letters: [], // {char} slots for the current word's letters (provisional feedback)
  pendingWords: [], // {symbols} of words sent to /api/decode and not yet decoded
  settings: normalizeSettings(readStored(SETTINGS_KEY)),
  calibrationDots: [],
  calibrationDashes: [],
  calibrationDownT: null,
  calibrating: false, // true while /api/calibrate is in flight
  decodeChain: Promise.resolve(),
  signalSeq: 0, // bumped on every press while signaling; a stale message end is dropped
};

const switchInput = createSwitchInput();
const gapMeter = createGapMeter(document.getElementById("gap-meter"));
const reference = createMorseReference(document.getElementById("morse-reference"));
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
  // The current letter is what follows the last committed letter's space.
  reference.update(state.provisional.split(" ").at(-1), state.settings.showReference);
  if (!state.settings.visualSymbols) {
    el.symbols.textContent = "";
    return;
  }
  const words = [...state.pendingWords.map((w) => w.symbols), state.provisional];
  el.symbols.textContent = words
    .map((symbols) => symbols.trim())
    .filter((symbols) => symbols.length > 0)
    .map((symbols) => [...symbols].map((s) => SYMBOL_GLYPHS[s]).join(""))
    .join(" / ");
}

function renderLetters() {
  el.letters.textContent = state.letters.map((slot) => slot.char).join("");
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

/** Calibration asks for 5 dots, then 5 dashes. */
function renderCalibration() {
  const onDashes = state.calibrationDots.length >= CALIBRATION_PRESSES;
  const kind = onDashes ? "dashes" : "dots";
  const count = onDashes ? state.calibrationDashes.length : state.calibrationDots.length;
  el.calibrateInstruction.textContent = CALIBRATION_TEXT[kind];
  el.calibrateKind.textContent = onDashes ? "Dashes" : "Dots";
  el.calibrateCount.textContent = `${count} / ${CALIBRATION_PRESSES}`;
}

function startCalibration() {
  signalBuilder?.reset();
  gapMeter.stop();
  state.calibrationDots = [];
  state.calibrationDashes = [];
  state.calibrationDownT = null;
  renderCalibration();
  showScreen("calibrate");
}

function startSignaling(unit) {
  state.unit = unit;
  if (signalBuilder) {
    signalBuilder.setUnit(unit);
    signalBuilder.reset();
  } else {
    signalBuilder = createSignalBuilder({ unit, onSymbol, onLetter, onWord, onMessageEnd });
  }
  gapMeter.stop();
  state.provisional = "";
  state.letters = [];
  renderSymbols();
  renderLetters();
  renderRawText();
  showScreen("signal");
}

function calibrationFailureMessage(err) {
  if (err.status === 422) {
    return "Your long presses were not clearly longer than your short ones. Please try again and hold the dashes longer.";
  }
  return `Calibration failed: ${err.message}. Please calibrate again.`;
}

function handleCalibrationSwitch(event) {
  if (state.calibrating) return; // waiting for /api/calibrate
  if (event.type === "down") {
    playClick();
    state.calibrationDownT = event.t;
    return;
  }
  if (state.calibrationDownT === null) return; // release of a press made elsewhere
  const held = Math.min(MAX_EVENT_MS, Math.max(MIN_EVENT_MS, event.t - state.calibrationDownT));
  state.calibrationDownT = null;
  const onDashes = state.calibrationDots.length >= CALIBRATION_PRESSES;
  (onDashes ? state.calibrationDashes : state.calibrationDots).push(held);
  renderCalibration();
  if (state.calibrationDashes.length < CALIBRATION_PRESSES) return;

  state.calibrating = true;
  api
    .calibrateDotsAndDashes(state.calibrationDots, state.calibrationDashes)
    .then((unit) => {
      localStorage.setItem(UNIT_KEY, JSON.stringify(unit));
      clearStatus();
      startSignaling(unit);
    })
    .catch((err) => {
      console.error("Calibration failed:", err);
      showStatus(calibrationFailureMessage(err));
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
  if (event.type === "down") gapMeter.stop();
  else gapMeter.start(event.t, state.unit);
}

function onSymbol(symbol) {
  state.provisional += symbol;
  renderSymbols();
}

/**
 * Show a finished letter right away (provisional feedback). The letter is decoded
 * by the backend; the word decode later is still the authoritative text.
 */
function onLetter(events) {
  const slot = { char: PENDING_LETTER };
  state.provisional += " ";
  state.letters.push(slot);
  renderSymbols();
  renderLetters();
  api
    .decode(events, state.unit)
    .then((text) => {
      slot.char = text;
    })
    .catch((err) => {
      console.error("Letter decode failed:", err);
      showStatus(`Could not show the last letter: ${err.message}`);
      slot.char = "?";
    })
    .finally(renderLetters);
}

/** Decode one finished word. Words are decoded in order, one request at a time. */
function onWord(events) {
  const word = { symbols: state.provisional };
  const unit = state.unit;
  state.provisional = "";
  state.letters = [];
  state.pendingWords.push(word);
  renderSymbols();
  renderLetters();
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
