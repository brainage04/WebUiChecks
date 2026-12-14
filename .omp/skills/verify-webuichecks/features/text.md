# Clipping reports

The report identifies overflowing content before the Save action.

## Sub-features

- `text-selector` locates the clipped element.
- `text-message` describes horizontal clipping.

## How to get to it (user POV)

Register `/failure` with the public runner.

## Driving it with the Playwright consumer

Preconditions: Use the consumer fixture with its narrow div.

- **Audit.** Run Launch. Inspect `findings` for `check` equal to `text` and `selector` equal to `div`.

## Gotchas

The clipped status is intentional. An empty report fails this check.
