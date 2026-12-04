---
inclusion: fileMatch
fileMatchPattern: ["frontend/**/*"]
---

# Accessibility Standards

Our users may have very limited movement, low energy, and sometimes reduced vision.
Accessibility is the product, not a polish step.

## Single-switch operation
- Every action in the app must be reachable with ONE binary input (press/release).
  This includes starting calibration, choosing quick phrases, accepting or rejecting
  an AI correction, clearing text, and speaking the message.
- Use scanning for menus: options are highlighted one at a time, and a press selects
  the highlighted option. Scan speed must be adjustable.
- Any key, mouse button, or touch counts as the switch. Do not require a specific key.

## Timing
- Never use fixed timeouts that the user cannot adjust. All timing derives from the
  calibrated unit or from settings.
- No action may expire while the user is still signaling.

## Visual design
- Body text at least 24px; decoded message text at least 48px.
- Text contrast at least 4.5:1 (WCAG AA); large text at least 3:1.
- Click/touch targets at least 64x64px.
- Never rely on color alone; pair color with shape, text, or icon.
- No content flashes more than 3 times per second (WCAG 2.3.1). This matters for
  the "telegraph light" effect.
- Respect `prefers-reduced-motion`: disable non-essential animation.

## Feedback
- Every signal gets immediate feedback: visual (dot/dash appears) AND audio
  (telegraph click), each of which can be turned off.
- Decoded text lives in a region with `aria-live="polite"`.
- Always show both the raw decoded text and the AI suggestion, clearly labeled.

## Webcam and privacy
- Ask before turning on the camera and explain in one sentence that video never
  leaves the device.
- Show a visible indicator while the camera is active, and a one-switch way to stop it.

## Theme vs. accessibility
The telegraph-office theme (brass, paper, ink) is welcome, but readability always wins.
No textured backgrounds behind text, no decorative fonts for message text.
