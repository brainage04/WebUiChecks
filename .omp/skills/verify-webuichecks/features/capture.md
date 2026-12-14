# Screenshot failures

The report distinguishes screenshot errors from interaction errors.

## Sub-features

- `capture-image` records a write failure.
- `capture-json` preserves the audit.

## How to get to it (user POV)

Choose an output directory with an unwritable screenshot destination.

## Driving it with the Playwright consumer

Preconditions: The fixture creates a directory named `page.png`.

- **Capture.** Run Launch and check `screenshotError` for `EISDIR`. Read the same JSON for the text finding.

## Gotchas

No image exists in this case. The directory alone proves nothing.
