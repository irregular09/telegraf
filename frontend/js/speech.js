// Text-to-speech through the Web Speech API (speechSynthesis).
// The caller (app.js) shows the thrown error message when speech is unavailable.

export const SPEECH_UNAVAILABLE_MESSAGE = "Speech is unavailable in this browser";

const LANG = "en-US";

/**
 * Report whether the browser supports speechSynthesis.
 * @returns {boolean}
 */
export function isAvailable() {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function"
  );
}

/**
 * Cancel any ongoing utterance, then speak text in English.
 * @param {string} text
 * @throws {Error} when speechSynthesis is unavailable.
 */
export function speak(text) {
  if (!isAvailable()) {
    throw new Error(SPEECH_UNAVAILABLE_MESSAGE);
  }
  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(String(text));
  utterance.lang = LANG;
  window.speechSynthesis.speak(utterance);
}
