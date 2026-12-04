---
inclusion: always
---

# Code Quality and Honesty Rules

These rules exist because AI-generated code can look finished while silently not
working. A green test suite is not proof of working code. Follow these rules strictly.

## Errors must be visible
- NEVER write a bare `except:` or `except Exception:` that swallows the error.
- Catch only specific exceptions you can actually handle, and log or re-raise the rest.
- The ONLY allowed broad catch is in `correction/base.py`, where an LLM failure must
  fall back to the local corrector. That catch must log the error and record
  `source: "fallback"` in the response.

```python
# Forbidden
try:
    text = decode(events, unit)
except:
    return None

# Allowed
try:
    result = llm_corrector.correct(text)
except (TimeoutError, ProviderError) as err:
    logger.warning("LLM correction failed, using fallback: %s", err)
    result = fallback_corrector.correct(text)
```

## No fake implementations
- Never return a placeholder value (`None`, `""`, `[]`, a hard-coded example) just to
  satisfy a type hint, a linter, or a test.
- Never leave `pass`, `TODO`, or `NotImplementedError` in a task you mark as complete.
- If something cannot be implemented as specified, STOP and say so clearly instead of
  shipping a stub.

## Tests must test behavior
- Every test must assert on an actual output or effect, not just that something
  imports, exists, or does not crash.
- Never weaken, delete, or skip a failing test to make the suite pass. If a test seems
  wrong, explain why and ask before changing it.
- Never mock the function under test.

## Report honestly
- When finishing a task, state what was implemented, what was NOT, and any known
  limitations or assumptions.
- If you ran the tests, say so and report the real result. If you did not run them,
  say that too.

## Keep changes small
- One task, one focused change. Do not refactor unrelated code in the same step.
- Do not add dependencies without asking (see tech steering).
