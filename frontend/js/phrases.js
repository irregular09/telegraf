// Quick phrases and the single-switch scanner shared by the Scanning_Menu and
// the Phrase_Board. One option is highlighted at a time; the highlight moves to
// the next option every Scan_Interval and wraps from the last to the first.

/** The Phrase_Board phrases, in scanning order. app.js adds the "Back" option. */
export const PHRASES = Object.freeze([
  "I am thirsty",
  "I am in pain",
  "Call the nurse",
  "Yes",
  "No",
  "Thank you",
]);

/** Shortest Scan_Interval. Also keeps the highlight far below 3 changes per second. */
export const MIN_SCAN_INTERVAL_MS = 1500;
/** Longest Scan_Interval, matching the Settings_Panel range. */
export const MAX_SCAN_INTERVAL_MS = 6000;

/**
 * Clamp a Scan_Interval into [MIN_SCAN_INTERVAL_MS, MAX_SCAN_INTERVAL_MS].
 * @param {number} ms
 * @returns {number}
 * @throws {RangeError} if ms is not a finite number.
 */
export function clampScanInterval(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) {
    throw new RangeError(`Invalid scan interval ${ms}: must be a finite number`);
  }
  return Math.min(MAX_SCAN_INTERVAL_MS, Math.max(MIN_SCAN_INTERVAL_MS, ms));
}

function requireFunction(name, fn) {
  if (typeof fn !== "function") {
    throw new TypeError(`${name} must be a function`);
  }
  return fn;
}

/**
 * Create a single-switch scanner.
 *
 * - `start()` re-reads `getOptions()` and the interval, highlights the first
 *   option immediately, then advances one option per interval, wrapping around.
 *   Calling `start()` while running restarts from the first option.
 * - `stop()` cancels the timer and clears the highlight state.
 * - `select()` returns the highlighted option, or null when nothing is
 *   highlighted (scanner stopped, or `getOptions()` returned no options).
 *   It does not stop scanning; the caller decides what happens next.
 *
 * `onHighlight(index, option, options)` is called on every highlight change.
 * The interval is clamped to [1500, 6000] ms, so the highlight never changes
 * more than 3 times per second.
 *
 * @template T
 * @param {{getOptions: () => T[],
 *          intervalMs: number | (() => number),
 *          onHighlight: (index: number, option: T, options: T[]) => void}} config
 *   `intervalMs` may be a getter so a changed setting applies on the next start().
 * @returns {{start: () => void, stop: () => void, select: () => T | null}}
 */
export function createScanner({ getOptions, intervalMs, onHighlight }) {
  const readOptions = requireFunction("getOptions", getOptions);
  const emitHighlight = requireFunction("onHighlight", onHighlight);
  const readInterval =
    typeof intervalMs === "function" ? intervalMs : () => intervalMs;
  clampScanInterval(readInterval()); // fail fast on an invalid interval

  let options = [];
  let index = -1;
  let timer = null;

  function highlight(nextIndex) {
    index = nextIndex;
    emitHighlight(index, options[index], options);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    options = [];
    index = -1;
  }

  function start() {
    stop();
    const fresh = readOptions();
    if (!Array.isArray(fresh)) {
      throw new TypeError("getOptions must return an array");
    }
    options = fresh.slice();
    if (options.length === 0) {
      return;
    }
    const interval = clampScanInterval(readInterval());
    highlight(0);
    timer = setInterval(() => highlight((index + 1) % options.length), interval);
  }

  function select() {
    return index >= 0 ? options[index] : null;
  }

  return { start, stop, select };
}
