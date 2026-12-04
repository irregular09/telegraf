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
 * Convert text to sentence case so voices read words, not letters
 * ("I AM THIRSTY" -> "I am thirsty"). The pronoun "I" stays capitalized.
 * @param {string} text
 * @returns {string}
 */
export function toSentenceCase(text) {
  return String(text)
    .toLowerCase()
    .replace(/\bi\b/g, "I")
    .replace(/(^\s*|[.!?]\s+)([a-z])/g, (_match, lead, letter) => lead + letter.toUpperCase());
}

/**
 * Cancel any ongoing utterance, then speak text in English.
 * The text is spoken in sentence case; callers keep their own display text.
 * @param {string} text
 * @throws {Error} when speechSynthesis is unavailable.
 */
export function speak(text) {
  if (!isAvailable()) {
    throw new Error(SPEECH_UNAVAILABLE_MESSAGE);
  }
  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(toSentenceCase(text));
  utterance.lang = LANG;
  window.speechSynthesis.speak(utterance);
}
