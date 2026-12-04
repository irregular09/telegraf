// Turns Switch_Events ({type: "down" | "up", t}) into Signal_Events ({on, ms})
// and detects word gaps and message-end pauses.
//
// Thresholds mirror backend/app/morse/timing.py. The backend decode is
// authoritative; classify() only drives provisional on-screen feedback.

/** An on-duration greater than this many Units is a dash; otherwise a dot. */
export const DASH_UNITS = 2;
/** An off-duration greater than this many Units ends a letter (decoded by the backend). */
export const LETTER_GAP_UNITS = 2;
/** An off-duration greater than this many Units ends a word. */
export const WORD_GAP_UNITS = 4.4;
/** An off-duration greater than this many Units ends the message. */
export const MESSAGE_END_UNITS = 10;

/** Smallest ms value sent to the backend (it requires ms > 0). */
export const MIN_EVENT_MS = 1;
/** Largest ms value sent to the backend (it requires ms <= 10000). */
export const MAX_EVENT_MS = 10_000;

function isValidUnit(unit) {
  return typeof unit === "number" && Number.isFinite(unit) && unit > 0;
}

function requireUnit(unit) {
  if (!isValidUnit(unit)) {
    throw new RangeError(`Invalid unit ${unit}: must be a finite number > 0`);
  }
  return unit;
}

function requireCallback(name, fn) {
  if (typeof fn !== "function") {
    throw new TypeError(`${name} must be a function`);
  }
  return fn;
}

/** Clamp a measured duration into the backend's valid Duration range. */
function clampMs(ms) {
  return Math.min(MAX_EVENT_MS, Math.max(MIN_EVENT_MS, ms));
}

/**
 * Classify an on-duration as a provisional dot or dash.
 * @param {number} ms - On-duration in milliseconds.
 * @param {number} unit - Calibrated Unit in milliseconds.
 * @returns {"." | "-"}
 */
export function classify(ms, unit) {
  return ms <= DASH_UNITS * unit ? "." : "-";
}

/**
 * Create a Signal_Builder.
 *
 * - `down` cancels pending timers and, if the current word already has a
 *   release, records the gap since that release as an off-event.
 * - `up` records the on-event, calls `onSymbol`, and starts the word timer
 *   (WORD_GAP_UNITS * unit) and message-end timer (MESSAGE_END_UNITS * unit).
 * - `up` also starts the letter timer (LETTER_GAP_UNITS * unit). It calls
 *   `onLetter(events)` with the finished letter's events, for provisional
 *   on-screen feedback only; the word decode stays authoritative.
 * - The word timer calls `onWord(events)` with the word's events (ending with
 *   an on-event; the trailing gap is never included) and starts a new word.
 * - The message-end timer calls `onMessageEnd()`.
 *
 * Every `ms` value handed to `onLetter` and `onWord` is clamped to
 * [MIN_EVENT_MS, MAX_EVENT_MS].
 *
 * @param {{unit: number, onSymbol: (s: "." | "-") => void,
 *          onLetter: (events: {on: boolean, ms: number}[]) => void,
 *          onWord: (events: {on: boolean, ms: number}[]) => void,
 *          onMessageEnd: () => void}} options
 * @returns {{handle: (e: {type: "down" | "up", t: number}) => void,
 *            reset: () => void, setUnit: (unit: number) => void}}
 */
export function createSignalBuilder({ unit, onSymbol, onLetter, onWord, onMessageEnd }) {
  let currentUnit = requireUnit(unit);
  const emitSymbol = requireCallback("onSymbol", onSymbol);
  const emitLetter = requireCallback("onLetter", onLetter);
  const emitWord = requireCallback("onWord", onWord);
  const emitMessageEnd = requireCallback("onMessageEnd", onMessageEnd);

  let events = [];
  let letterEvents = []; // events of the letter in progress (no gap after the letter)
  let downT = null; // timestamp of the current press, or null when released
  let lastUpT = null; // timestamp of the last release in the current word
  let letterTimer = null;
  let wordTimer = null;
  let messageTimer = null;

  function clearTimers() {
    clearTimeout(letterTimer);
    clearTimeout(wordTimer);
    clearTimeout(messageTimer);
    letterTimer = null;
    wordTimer = null;
    messageTimer = null;
  }

  function startNewWord() {
    events = [];
    letterEvents = [];
    lastUpT = null;
  }

  function flushLetter() {
    letterTimer = null;
    const letter = letterEvents;
    letterEvents = [];
    if (letter.length > 0) {
      emitLetter(letter);
    }
  }

  function flushWord() {
    wordTimer = null;
    const word = events;
    startNewWord();
    if (word.length > 0) {
      emitWord(word);
    }
  }

  function handleDown(t) {
    if (downT !== null) {
      return; // already pressed; ignore repeats
    }
    clearTimers();
    if (lastUpT !== null) {
      const gap = { on: false, ms: clampMs(t - lastUpT) };
      events.push(gap);
      // A letter still in progress means the gap was short: it stays inside the letter.
      if (letterEvents.length > 0) letterEvents.push(gap);
    }
    downT = t;
  }

  function handleUp(t) {
    if (downT === null) {
      return; // release without a matching press
    }
    const held = t - downT;
    downT = null;
    const press = { on: true, ms: clampMs(held) };
    events.push(press);
    letterEvents.push(press);
    lastUpT = t;
    emitSymbol(classify(held, currentUnit));

    letterTimer = setTimeout(flushLetter, LETTER_GAP_UNITS * currentUnit);
    wordTimer = setTimeout(flushWord, WORD_GAP_UNITS * currentUnit);
    messageTimer = setTimeout(() => {
      messageTimer = null;
      emitMessageEnd();
    }, MESSAGE_END_UNITS * currentUnit);
  }

  return {
    /** Feed one Switch_Event into the builder. Malformed events are ignored. */
    handle(event) {
      if (!event || !Number.isFinite(event.t)) {
        return;
      }
      if (event.type === "down") {
        handleDown(event.t);
      } else if (event.type === "up") {
        handleUp(event.t);
      }
    },

    /** Drop the current word, any press in progress, and all pending timers. */
    reset() {
      clearTimers();
      downT = null;
      startNewWord();
    },

    /** Use a new calibrated Unit for classification and future timers. */
    setUnit(newUnit) {
      currentUnit = requireUnit(newUnit);
    },
  };
}
