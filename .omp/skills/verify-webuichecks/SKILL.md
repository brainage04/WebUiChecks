---
name: verify-webuichecks
description: Verify WebUiChecks Playwright reports when an interaction or screenshot fails.
---

# WebUiChecks verification

## Doctor

Run `nomad-heavy --status` and `test -f tests/consumer.test.mjs` from a fresh checkout. Require an eligible node with Chrome and cached npm dependencies. Repeat after failures.

## Launch

```bash
proof=~/agent-work/ui-prompts-5654/verify/WebUiChecks
mkdir -p "$proof"
nomad-heavy --mem 2G --checkout "$PWD" --fetch test-results/consumers -- bash -ec 'npm ci --offline --no-audit --no-fund; export CHROMIUM_PATH=$(command -v google-chrome-stable); test -x "$CHROMIUM_PATH"; node --test --test-name-pattern="public runner retains" tests/consumer.test.mjs' >"$proof/run.log" 2>&1
```

Look for `public runner retains partial findings` and `pass 1`. The consumer starts a loopback server on a free port.

## Drive

The consumer runs `defineUiChecks` against `/failure` with one Save action. The fixture throws on purpose and reserves the screenshot path as a directory. Read `skill://verify-webuichecks/features/README.md` for individual checks.

## Evidence

Inspect `test-results/consumers/failure/artifacts/*/result.json`. Require `route` equal to `/failure`, one control, a text finding and both errors. The inner Playwright run must fail.

## Cleanup

The consumer closes the server. Run `mv test-results/consumers "$proof/"` with a fresh proof directory. Confirm `test -s "$proof"/consumers/failure/artifacts/*/result.json`. Discard the checkout.
