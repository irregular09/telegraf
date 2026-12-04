// All HTTP calls from the Frontend to the Telegraf Backend.
// This is the only module that uses fetch (Requirement 17.1).

/**
 * Send one request to the Backend and return the parsed JSON body.
 * Throws an Error with the HTTP status on a non-2xx response, and an Error
 * with a readable message when the server cannot be reached.
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
async function request(method, path, body) {
  const options = { method, headers: { Accept: "application/json" } };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, options);
  } catch (err) {
    // fetch rejects with a TypeError on network failure; anything else is unexpected.
    if (err instanceof TypeError) {
      throw new Error(`Cannot reach the server (${method} ${path})`, { cause: err });
    }
    throw err;
  }

  if (!response.ok) {
    const error = new Error(`${method} ${path} failed: HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/**
 * Check that the Backend is running.
 * @returns {Promise<{status: string}>} e.g. {status: "ok"}
 */
export function health() {
  return request("GET", "/api/health");
}

/**
 * Estimate the user's unit time from press durations.
 * @param {number[]} durations press durations in ms
 * @returns {Promise<number>} the unit time in ms
 */
export async function calibrate(durations) {
  const data = await request("POST", "/api/calibrate", { durations });
  if (typeof data.unit !== "number") {
    throw new Error("Calibrate response has no numeric unit");
  }
  return data.unit;
}

/**
 * Estimate the user's unit time from their own short and long presses.
 * @param {number[]} dots short-press durations in ms
 * @param {number[]} dashes long-press durations in ms
 * @returns {Promise<number>} the unit time in ms
 */
export async function calibrateDotsAndDashes(dots, dashes) {
  const data = await request("POST", "/api/calibrate", { dots, dashes });
  if (typeof data.unit !== "number") {
    throw new Error("Calibrate response has no numeric unit");
  }
  return data.unit;
}

/**
 * Decode timed signal events into text.
 * @param {{on: boolean, ms: number}[]} events
 * @param {number} unit the calibrated unit time in ms
 * @returns {Promise<string>} the decoded text
 */
export async function decode(events, unit) {
  const data = await request("POST", "/api/decode", { events, unit });
  if (typeof data.text !== "string") {
    throw new Error("Decode response has no text");
  }
  return data.text;
}

/**
 * Ask the Backend for a correction suggestion.
 * @param {string} text raw decoded text
 * @returns {Promise<{original: string, corrected: string, suggestions: string[], source: "llm" | "fallback"}>}
 */
export async function correct(text) {
  const data = await request("POST", "/api/correct", { text });
  if (typeof data.original !== "string" || typeof data.corrected !== "string") {
    throw new Error("Correct response is missing original or corrected text");
  }
  return data;
}
