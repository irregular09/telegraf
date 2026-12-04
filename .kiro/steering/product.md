---
inclusion: always
---

# Product: Telegraf

## One-liner
Telegraf resurrects Morse code, the language of the 1840s electric telegraph, as an
assistive communication tool for people who can only blink or press a single switch.

## The problem
People with severe motor impairments (ALS, locked-in syndrome, brainstem stroke,
advanced cerebral palsy, spinal cord injury) often keep only one or two reliable
movements, such as a blink or a twitch of one finger. Dedicated eye-gaze communication
devices are expensive and unavailable in many places. Morse code is a proven
single-switch input method, but raw Morse is unforgiving: a slightly long dot becomes
a dash, and the message is lost.

## Who it is for
- **Primary user:** a person with severe motor impairment who controls ONE signal
  (a blink, a key, a click). They may be tired, slow, and irregular in rhythm.
- **Secondary user:** a caregiver or family member who sets the app up, reads or hears
  the messages, and adjusts settings.

## Core experience (MVP)
1. **Calibrate:** the user taps or blinks a few dots and dashes; Telegraf learns their
   personal timing instead of forcing a fixed speed.
2. **Signal:** the user sends Morse with a single switch (keyboard, mouse, any key)
   or with eye blinks detected by the webcam.
3. **Decode:** an adaptive decoder turns the timings into letters.
4. **Correct:** an AI layer repairs likely mistakes ("I AM THIRSRY" -> "I AM THIRSTY")
   and suggests word completions.
5. **Speak:** the message is shown in large text and read aloud.
6. **Quick phrases:** a small board of urgent phrases ("I am in pain", "Call the nurse",
   "Yes", "No") selectable with the same single switch.

## Product principles
- **One switch is enough.** Every feature must be operable with a single binary input.
  If a feature needs a second input, it is not done.
- **Forgive the human.** Irregular timing and fatigue are normal, not errors.
  Prefer tolerant decoding and correction over strict rules.
- **Never put words in the user's mouth.** AI correction is a suggestion. The user
  (or caregiver) can always see what was actually typed and reject the correction.
  Never auto-speak an AI rewrite that changes the meaning.
- **Private by default.** Webcam frames are processed in the browser and are never
  uploaded or stored. Only decoded text is sent to the backend.
- **Works without AI.** If the LLM is unavailable, a local fallback still decodes and
  speaks. Communication must not depend on a network call.

## Non-goals (out of scope for the hackathon)
- No user accounts, login, or cloud storage of messages.
- No medical claims. Telegraf is a communication aid, not a medical device.
- No mobile native app; a responsive web app is enough.
- No eye-gaze cursor or on-screen keyboard; the input model is Morse only.

## Languages
- UI and demo in English (required by the hackathon).
- Indonesian is a stretch goal for UI text and speech.

## Theme (Kiroween: Resurrection)
The visual identity is a 19th-century telegraph office brought back to life:
brass, ink, paper tape, a sounder that clicks. Atmosphere must never reduce
readability or accessibility (see accessibility steering).

## Demo moment to design for
A person who can only blink sends their first sentence, "I AM THIRSTY", and the app
speaks it aloud. Every MVP decision should make this moment work reliably on video.
