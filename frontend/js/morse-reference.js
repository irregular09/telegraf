// Morse reference card: A-Z with their codes, and live prefix hints.
//
// While the user signals a letter, letters whose code starts with the dots and
// dashes typed so far are highlighted, an exact match gets a "✓", and the rest
// are dimmed. The card changes only on a switch release, never on its own.
//
// LETTER_CODES mirrors backend/app/morse/codebook.py; backend/tests/
// test_morse_reference.py fails if the two ever differ.

/** Morse codes for A-Z, the same as the backend codebook. */
export const LETTER_CODES = Object.freeze({
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.",
  H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.",
  O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-",
  V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
});

const GLYPHS = { ".": "•", "-": "—" };

/**
 * Render the card into `root` (which must contain an <ol class="reference-list">).
 * @param {HTMLElement} root
 * @returns {{update: (prefix: string, visible: boolean) => void}}
 */
export function createMorseReference(root) {
  const list = root.querySelector(".reference-list");
  const items = Object.entries(LETTER_CODES).map(([letter, code]) => {
    const li = document.createElement("li");
    li.className = "reference-item";
    const letterEl = document.createElement("span");
    letterEl.className = "reference-letter";
    letterEl.textContent = letter;
    const codeEl = document.createElement("span");
    codeEl.className = "reference-code";
    codeEl.textContent = [...code].map((s) => GLYPHS[s]).join("");
    codeEl.setAttribute("aria-label", code.replaceAll(".", "dot ").replaceAll("-", "dash ").trim());
    li.append(letterEl, codeEl);
    return { li, code };
  });
  list.replaceChildren(...items.map((item) => item.li));

  return {
    /**
     * Show or hide the card and mark the letters matching `prefix`.
     * An empty prefix (between letters) shows every letter plainly.
     */
    update(prefix, visible) {
      root.hidden = !visible;
      if (!visible) return;
      for (const { li, code } of items) {
        const matches = prefix.length > 0 && code.startsWith(prefix);
        li.classList.toggle("is-match", matches);
        li.classList.toggle("is-exact", matches && code === prefix);
        li.classList.toggle("is-dimmed", prefix.length > 0 && !matches);
      }
    },
  };
}
