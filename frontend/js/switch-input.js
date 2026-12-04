// Single-switch input: turns a key, mouse button, pen, or touch into Switch_Events.
//
// Every event has the shape {type: "down" | "up", t: timestampMs}. Any other input
// module (for example a future blink-input.js) exposes the same
// {subscribe, setEnabled} interface and event shape, so everything downstream is shared.

const NO_SWITCH_SELECTOR = "[data-no-switch]";

/**
 * Return true when the event started inside an element marked [data-no-switch]
 * (the settings button and the settings dialog).
 * @param {Event} event
 * @returns {boolean}
 */
function isInsideNoSwitch(event) {
  const el = event.target;
  return el instanceof Element && el.closest(NO_SWITCH_SELECTOR) !== null;
}

/**
 * Create a single-switch input bound to `target`.
 *
 * Only one press can be active at a time. Further presses, including keyboard
 * auto-repeat, are ignored until the release that matches the active press.
 * If the press is interrupted (pointercancel, the window losing focus, or the
 * switch being disabled), an "up" is emitted so the switch is never stuck down.
 *
 * @param {Window | Element} [target=window] where key and pointer events are heard
 * @returns {{
 *   subscribe: (fn: (event: {type: "down" | "up", t: number}) => void) => () => void,
 *   setEnabled: (enabled: boolean) => void,
 * }}
 */
export function createSwitchInput(target = window) {
  const listeners = new Set();
  let enabled = true;
  /** @type {string | null} "key:<code>" or "pointer:<pointerId>" while pressed */
  let activeSource = null;

  function emit(type) {
    const event = { type, t: performance.now() };
    for (const fn of [...listeners]) {
      fn(event);
    }
  }

  function press(source) {
    if (!enabled || activeSource !== null) return;
    activeSource = source;
    emit("down");
  }

  function release(source) {
    if (activeSource === null || activeSource !== source) return;
    activeSource = null;
    emit("up");
  }

  /** Release whatever press is active, regardless of its source. */
  function releaseActive() {
    if (activeSource !== null) release(activeSource);
  }

  function keySource(event) {
    return "key:" + (event.code || event.key);
  }

  function onKeyDown(event) {
    if (!enabled || isInsideNoSwitch(event)) return;
    if (event.code === "Space" || event.key === " ") {
      event.preventDefault(); // keep the page from scrolling
    }
    if (event.repeat) return;
    press(keySource(event));
  }

  function onKeyUp(event) {
    // Releases are not filtered by [data-no-switch]: focus may have moved while
    // the key was held, and the matching release must still end the press.
    if (event.code === "Space" || event.key === " ") {
      if (!isInsideNoSwitch(event)) event.preventDefault();
    }
    release(keySource(event));
  }

  function onPointerDown(event) {
    if (!enabled || isInsideNoSwitch(event)) return;
    press("pointer:" + event.pointerId);
  }

  function onPointerEnd(event) {
    // Handles both pointerup and pointercancel (for example, a touch taken over
    // by the browser for scrolling): either way the press is over.
    release("pointer:" + event.pointerId);
  }

  function onContextMenu(event) {
    // A long touch press is a dash, not a request for the context menu.
    if (enabled && !isInsideNoSwitch(event)) event.preventDefault();
  }

  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointerup", onPointerEnd);
  target.addEventListener("pointercancel", onPointerEnd);
  target.addEventListener("contextmenu", onContextMenu);
  // The release of a key held while the window loses focus never arrives.
  window.addEventListener("blur", releaseActive);

  return {
    /**
     * Register a listener for Switch_Events.
     * @param {(event: {type: "down" | "up", t: number}) => void} fn
     * @returns {() => void} a function that removes the listener
     */
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },

    /**
     * Enable or disable the switch. While disabled no Switch_Events are emitted.
     * Disabling during a press first emits its "up", so downstream state is never
     * left with an unmatched "down".
     * @param {boolean} value
     */
    setEnabled(value) {
      const next = Boolean(value);
      if (!next) releaseActive();
      enabled = next;
    },
  };
}
