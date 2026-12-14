---
name: verify-webuichecks
description: Verify WebUiChecks Playwright reports when an interaction or screenshot fails.
---

# WebUiChecks verification

## Doctor

Run `nomad-heavy --status`, `test ! -e test-results/consumers` and `test -f tests/consumer.test.mjs` from a fresh checkout. Require an eligible node with Nix and npm. Repeat after failures.

## Launch

```bash
root=~/agent-work/"${TASK:?set TASK to the task name}"/verify/WebUiChecks
mkdir -p "$root"
proof=$(mktemp -d "$root/text-action-capture.XXXXXX")
nomad-heavy --mem 3G --checkout "$PWD" --fetch test-results/consumers -- bash -ec 'npm ci --ignore-scripts --no-audit --no-fund; nix shell nixpkgs#chromium -c bash -ec "export CHROMIUM_PATH=\$(command -v chromium); node --test --test-name-pattern=\"public runner retains\" tests/consumer.test.mjs"' >"$proof/run.log" 2>&1
```

Look for `public runner retains partial findings` and `pass 1`. The consumer starts a loopback server on a free port.

## Drive

The consumer runs `defineUiChecks` against `/failure` with one Save action. The fixture throws on purpose and reserves the screenshot path as a directory. Read `skill://verify-webuichecks/features/README.md` for individual checks.

## Evidence

Inspect `test-results/consumers/failure/artifacts/*/result.json`. Require `route` equal to `/failure`, one control, a text finding and both errors. The inner Playwright run must fail.

## Cleanup

The consumer closes the server. Run `mv test-results/consumers "$proof/"` with a fresh proof directory. Confirm `test -s "$proof"/consumers/failure/artifacts/*/result.json`. Discard the checkout.
