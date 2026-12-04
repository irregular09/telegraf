// Scanning_Menu, Phrase_Board, and the caregiver Settings_Panel.
//
// This module owns the DOM of the #menu and #phrases sections and the settings
// dialog. App state stays in app.js; this module reads it through getters and
// reports user actions through callbacks. It makes no Backend calls.

import { clampScanInterval, createScanner, PHRASES } from "./phrases.js";
import { speak, SPEECH_UNAVAILABLE_MESSAGE } from "./speech.js";

export const SETTINGS_KEY = "telegraf.settings";
const SCAN_STEP_MS = 100; // matches step="100" on #scan-interval

const byId = (id) => document.getElementById(id);

/**
 * Turn stored settings (any JSON value, or null) into valid settings.
 * Invalid or missing fields use the defaults. A null scanIntervalMs means
 * "derive the Scan_Interval from the Unit" (Requirement 14.1).
 * @param {unknown} stored
 * @returns {{scanIntervalMs: number | null, clickSound: boolean, visualSymbols: boolean,
 *            showReference: boolean}}
 */
export function normalizeSettings(stored) {
  const s = stored !== null && typeof stored === "object" ? stored : {};
  const interval = s.scanIntervalMs;
  return {
    scanIntervalMs:
      typeof interval === "number" && Number.isFinite(interval)
        ? clampScanInterval(interval)
        : null,
    clickSound: typeof s.clickSound === "boolean" ? s.clickSound : true,
    visualSymbols: typeof s.visualSymbols === "boolean" ? s.visualSymbols : true,
    showReference: typeof s.showReference === "boolean" ? s.showReference : true,
  };
}

/** Render options as <li class="option"> items and return the items. */
function renderOptions(list, options) {
  list.replaceChildren(
    ...options.map((option) => {
      const li = document.createElement("li");
      li.className = "option";
      li.textContent = option.label;
      return li;
    }),
  );
}

function scannerFor(list, buildOptions, getIntervalMs) {
  return createScanner({
    getOptions: () => {
      const options = buildOptions();
      renderOptions(list, options);
      return options;
    },
    intervalMs: getIntervalMs,
    onHighlight: (index) => {
      [...list.children].forEach((li, i) => li.classList.toggle("is-highlighted", i === index));
    },
  });
}

/**
 * Create the Scanning_Menu and Phrase_Board.
 *
 * `getMessage()` returns null (no message) or `{original, corrected}`, where
 * `corrected` is null when no suggestion is available. "Speak suggestion" is
 * skipped when there is no suggestion or it equals the original, and both speak
 * options are skipped when there is no message (Requirements 12.8, 12.9).
 * Speaking keeps the current board open and restarts scanning; nothing is ever
 * spoken except on a selection (Requirement 11.6).
 *
 * @param {{getMessage: () => ({original: string, corrected: string | null} | null),
 *          getIntervalMs: () => number,
 *          showScreen: (name: "menu" | "phrases") => void,
 *          showStatus: (message: string) => void,
 *          onClear: () => void,
 *          onRecalibrate: () => void}} config
 * @returns {{open: () => void, select: () => void, restart: () => void}}
 */
export function createMenu({ getMessage, getIntervalMs, showScreen, showStatus, onClear, onRecalibrate }) {
  const correction = byId("correction");
  const typedText = byId("typed-text");
  const suggestionRow = byId("suggestion-row");
  const suggestionText = byId("suggestion-text");
  /** @type {"menu" | "phrases" | null} the board that is scanning */
  let active = null;

  function say(text) {
    try {
      speak(text);
    } catch (err) {
      if (!(err instanceof Error) || err.message !== SPEECH_UNAVAILABLE_MESSAGE) throw err;
      showStatus(err.message);
    }
    boards[active].start(); // stay on this board and scan from the top
  }

  function leave(callback) {
    boards[active]?.stop();
    active = null;
    correction.hidden = true;
    callback();
  }

  function show(name) {
    boards[active]?.stop();
    active = name;
    showScreen(name);
    boards[name].start();
  }

  function menuOptions() {
    const message = getMessage();
    const options = [];
    if (message) {
      const { original, corrected } = message;
      if (corrected !== null && corrected !== original) {
        options.push({ label: "Speak suggestion", run: () => say(corrected) });
      }
      options.push({ label: "Speak original", run: () => say(original) });
    }
    options.push(
      { label: "Clear", run: () => leave(onClear) },
      { label: "Quick phrases", run: () => show("phrases") },
      { label: "Recalibrate", run: () => leave(onRecalibrate) },
    );
    return options;
  }

  function phraseOptions() {
    return [
      ...PHRASES.map((phrase) => ({ label: phrase, run: () => say(phrase) })),
      { label: "Back", run: () => show("menu") },
    ];
  }

  const boards = {
    menu: scannerFor(byId("menu-options"), menuOptions, getIntervalMs),
    phrases: scannerFor(byId("phrase-options"), phraseOptions, getIntervalMs),
  };

  return {
    /** Show the message (if any) with its suggestion and start scanning the menu. */
    open() {
      const message = getMessage();
      correction.hidden = message === null;
      typedText.textContent = message?.original ?? "";
      const hasSuggestion = message !== null && message.corrected !== null;
      suggestionRow.hidden = !hasSuggestion;
      suggestionText.textContent = hasSuggestion ? message.corrected : "";
      show("menu");
    },

    /** Run the highlighted option of the scanning board, if any. */
    select() {
      boards[active]?.select()?.run();
    },

    /** Restart the scanning board so a changed Scan_Interval takes effect. */
    restart() {
      boards[active]?.start();
    },
  };
}

/**
 * Wire the settings button and dialog. Opening fills the form from the current
 * settings and calls `onOpen`. Closing (Done or Escape) saves the settings to
 * localStorage and passes them to `onClose`. The Scan_Interval is stored only
 * when the caregiver changed it, so an untouched value keeps following the Unit.
 *
 * @param {{getSettings: () => ReturnType<typeof normalizeSettings>,
 *          getIntervalMs: () => number,
 *          onOpen: () => void,
 *          onClose: (settings: ReturnType<typeof normalizeSettings>) => void}} config
 */
export function bindSettingsDialog({ getSettings, getIntervalMs, onOpen, onClose }) {
  const dialog = byId("settings-dialog");
  const interval = byId("scan-interval");
  const clickSound = byId("click-sound");
  const visualSymbols = byId("visual-symbols");
  const showReference = byId("show-reference");
  let shownInterval = null;

  byId("settings-button").addEventListener("click", () => {
    const settings = getSettings();
    shownInterval = Math.round(getIntervalMs() / SCAN_STEP_MS) * SCAN_STEP_MS;
    interval.value = String(shownInterval);
    clickSound.checked = settings.clickSound;
    visualSymbols.checked = settings.visualSymbols;
    showReference.checked = settings.showReference;
    onOpen();
    dialog.showModal();
  });

  dialog.addEventListener("close", () => {
    const previous = getSettings();
    const typed = interval.valueAsNumber;
    const changed = Number.isFinite(typed) && typed !== shownInterval;
    const settings = {
      scanIntervalMs: changed ? clampScanInterval(typed) : previous.scanIntervalMs,
      clickSound: clickSound.checked,
      visualSymbols: visualSymbols.checked,
      showReference: showReference.checked,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    onClose(settings);
  });
}
