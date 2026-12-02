# Web UI checks

A framework-agnostic Playwright kit for local or CI dev servers. It writes local JSON and PNG artifacts. It does not upload results.

## Install

Install `@playwright/test` and this private Git dependency in your app's development dependencies:

```sh
npm install --save-dev @playwright/test git+https://github.com/brainage04/web-ui-checks.git
```

Create `tests/ui.spec.mjs`:

```js
import {defineUiChecks} from '@brainage04/web-ui-checks';

defineUiChecks({
  baseURL: process.env.UI_BASE_URL ?? 'http://127.0.0.1:3000',
  routes: ['/', '/settings'],
  executablePath: process.env.CHROMIUM_PATH,
  outputDir: 'test-results/ui-checks',
});
```

Start your app's synthetic test server, then run:

```sh
CHROMIUM_PATH="$(command -v chromium)" npx playwright test tests/ui.spec.mjs --workers=1
```

Run the same command in CI after starting the test server. Preserve `test-results/ui-checks` as a private job artifact. This repo's fixture CI demonstrates a system Chromium installation. Playwright's browser download is unnecessary when `executablePath` names a compatible Chromium.

## Checks

| Complaint | Check | Configuration |
| --- | --- | --- |
| Layout jumps | Animation-frame bounding boxes around repeated control actions, including transient loading states | `tolerance`, `repetitions`, `observationMs` |
| Remote errors | Newly visible errors must be within `errorDistance` CSS pixels of the triggering control or fully in the viewport | `errorSelector`, `errorDistance` |
| Alignment and wasted width | Table columns must share computed alignment. Numeric columns align right unless `data-ui-align` declares an alternative. List items share edges. Excessive unused cell width and table inset fail | `maximumColumnWaste`, `minimumWasteWidth`, `tableInset` |
| Spacing | Like component groups must share padding and title offsets. Inline icons must have space from adjacent text nodes | `componentSelector`, `minimumIconGap` |
| Text | Horizontal overflow, clipped vertical content, multiline buttons and single-word final lines fail | `tolerance` |
| Reflow | All checks run in eight desktop/phone, zoom and density combinations | `matrix` |

Defaults live in `audit.mjs` and `index.mjs`. The default matrix combines desktop 1280 × 900 at 100%, 200% and 400% with phone 390 × 844, each at device scale 1 and 2. Zoom is a reflow emulation: viewport CSS dimensions divide by the zoom factor, and device scale multiplies by it. It does not manipulate browser chrome zoom. It exercises the corresponding available CSS space and pixel density, rather than browser zoom-specific APIs or resolution media queries.

## App semantics

Use a disposable app instance with synthetic data. Automatic actions can submit forms, delete records, follow links or trigger downloads. Never point this at production or real user content.

The kit discovers initially visible enabled buttons, inputs, selects, textareas, links, summaries, ARIA buttons and contenteditable regions. Each control starts from a fresh visit to the route. Every discovered control is exercised repeatedly. `interactions` overrides specific discovered controls without replacing the rest:

```js
interactions: {
  '/settings': [
    {selector: '#name', action: 'fill', value: 'Example'},
    {selector: '#attachment', action: 'upload', value: 'tests/example.txt'},
    {selector: '#custom-widget', action: 'custom', run: async (page, control) => {
      await control.press('ArrowRight');
    }},
  ],
},
contextOptions: {storageState: 'tests/auth.json'},
```

Custom scenarios must use real page controls. `setup: async (page, route) => { ... }` runs after each route load and before discovery, for opening a dialog or preparing a form. Add scenarios for controls revealed by dialogs and menus, server validation, successful submissions, and business-specific states. Generic fill data does not guarantee each app's validation or submit branch executes. Color and file inputs require a suitable custom/upload interaction. Increase `observationMs` to cover the app's longest loading state.

Mark repeated components with `data-ui-component="card"`. The same name establishes the spacing group. `errorSelector` must include the app's errors when it does not use alert/invalid semantics or `.error`. A newly visible error or changed error text is checked. A distant error is accepted when fully visible, as required by the proximity-or-viewport contract. Numeric columns default to right alignment, including their headers. A cell's `data-ui-align` declares an intentional column alignment. Wasted-width and orphan-word rules are heuristics. Configure thresholds to the app's design contract rather than silently accepting findings.

An element subtree with `data-ui-check-ignore` is excluded. Use this only for a documented intentional exception, such as an animated media surface, never to hide a failing control. Intentional disclosure shifts also need an explicit app contract. Navigation and replaced controls restart from the source route for the next repetition, recorded in `resets`. Audit destination routes separately. Shadow DOM and cross-origin frames need app-owned scenarios.

## Fixture evidence

`npm test` serves six independent bad/good page pairs from `tests/fixtures.mjs` and checks each pair across the full matrix. Each bad page must produce its expected finding, and each good page must have no findings. The responsive bad page fails only where its fixed width exceeds the available CSS viewport. `test-results/fixtures.json` records every finding and geometry.

Source: `audit.mjs` implements geometry/error/static checks. `index.mjs` implements discovery, repeated actions, matrix registration and artifacts. `tests/fixtures.test.mjs` defines the acceptance assertions.
