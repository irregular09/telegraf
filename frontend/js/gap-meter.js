// Gap meter: while the switch is released, a bar fills with the time since the
// release and marks the letter-gap and word-gap thresholds. The user can see
// when the next press will start a new letter or a new word.
//
// The thresholds come from signal.js, which mirrors backend/app/morse/timing.py.

import { LETTER_GAP_UNITS, WORD_GAP_UNITS } from "./signal.js";

/** The bar spans this many Units, so the "word" mark sits at 80% of its width. */
const SCALE_UNITS = WORD_GAP_UNITS * 1.25;

function percent(units) {
  return (Math.min(Math.max(units, 0), SCALE_UNITS) / SCALE_UNITS) * 100;
}

/**
 * Create a gap meter on an element that contains `.gap-fill` and two marks,
 * `[data-mark="letter"]` and `[data-mark="word"]`.
 *
 * With `prefers-reduced-motion: reduce`, the fill jumps from mark to mark
 * instead of growing smoothly.
 *
 * @param {HTMLElement} root
 * @returns {{start: (t: number, unit: number) => void, stop: () => void}}
 */
export function createGapMeter(root) {
  const fill = root.querySelector(".gap-fill");
  const marks = [
    { el: root.querySelector('[data-mark="letter"]'), name: "letter", units: LETTER_GAP_UNITS },
    { el: root.querySelector('[data-mark="word"]'), name: "word", units: WORD_GAP_UNITS },
  ];
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  let frame = null;
  let releaseT = 0;
  let unit = 1;

  for (const mark of marks) {
    mark.el.style.left = `${percent(mark.units)}%`;
  }

  /** Draw the meter for a gap of `units`. A mark is reached once the gap exceeds it. */
  function render(units) {
    let shown = units;
    if (reducedMotion?.matches) {
      const passed = marks.filter((mark) => units > mark.units);
      shown = passed.length > 0 ? passed[passed.length - 1].units : 0;
    }
    fill.style.width = `${percent(shown)}%`;
    for (const mark of marks) {
      const reached = units > mark.units;
      if (mark.el.classList.contains("is-reached") !== reached) {
        mark.el.classList.toggle("is-reached", reached);
        mark.el.textContent = reached ? `✓ ${mark.name}` : mark.name;
      }
    }
  }

  function tick(now) {
    const units = (now - releaseT) / unit;
    render(units);
    // Stop once the bar is full; it stays full until the next press.
    frame = units < SCALE_UNITS ? requestAnimationFrame(tick) : null;
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    render(0);
  }

  return {
    /** Start filling from a release at time `t` (performance.now() ms). */
    start(t, newUnit) {
      stop();
      releaseT = t;
      unit = newUnit;
      frame = requestAnimationFrame(tick);
    },
    /** Empty the meter and stop updating it. */
    stop,
  };
}
