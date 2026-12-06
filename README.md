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
| Layout jumps | Animation-frame bounding boxes around repeated control actions, including the triggering control's outer bounds and transient loading states | `tolerance`, `repetitions`, `observationMs`, interaction `expectedChanges` |
| Remote errors | Newly visible errors must be within `errorDistance` CSS pixels of the triggering control or fully in the viewport | `errorSelector`, `errorDistance` |
| Alignment and wasted width | Table columns share rendered alignment edges and normalized CSS alignment. Numeric columns align right unless `data-ui-align` declares an alternative. Logical columns respect spans. List items share edges. Excessive unused column width and table inset fail | `maximumColumnWaste`, `minimumWasteWidth`, `tableInset` |
| Spacing | Like component groups share padding, title offsets and title-to-content gaps. Icons have space from adjacent labels, including wrapped icons and labels | `componentSelector`, `minimumIconGap` |
| Text | Horizontal overflow, clipped vertical content, multiline buttons and single-word final lines fail | `tolerance` |
| Reflow | All checks run in eight desktop/phone, zoom and density combinations | `matrix` |

Defaults live in `audit.mjs` and `index.mjs`. The default matrix combines desktop 1280 × 900 at 100%, 200% and 400% with phone 390 × 844, each at device scale 1 and 2. Zoom is a reflow emulation: viewport CSS dimensions divide by the zoom factor, and device scale multiplies by it. It does not manipulate browser chrome zoom. It exercises the corresponding available CSS space and pixel density, rather than browser zoom-specific APIs or resolution media queries.

## Settings placement

`expectNoSettingsControls(page, options)` waits for the required `options.ready` condition, then asserts that the page has no stored-configuration controls. Pass a locator that becomes visible only after the app finishes loading its controls, or an async function that waits for that state. The caller must cover any subsequent loading or interactions with another assertion after their ready condition. The helper inspects visible controls throughout the document, including below the fold. It permits button or link entries whose accessible name, as calculated by Playwright, is exactly `Settings`, `Preferences` or `Options`, or `Open/Show/Go to` one of those. Configuration terms in labels, control text, names, ids, placeholders or test ids fail. Identifier attributes split camelCase and PascalCase words before matching. Editable input values and textarea contents do not identify settings. Password inputs fail. Switches and checkboxes fail unless the app declares them operational. Use it on the home or first route in the app's UI tests:

```js
import {expectNoSettingsControls} from '@brainage04/web-ui-checks';

test('home keeps settings behind their entry', async ({page}) => {
  await page.goto(process.env.UI_BASE_URL ?? 'http://127.0.0.1:3000');
  await expectNoSettingsControls(page,{
    ready:page.locator('main[data-ready="true"]'),
  });
});
```

The example app sets `data-ready="true"` on its main element after rendering its loaded controls. Use your app's actual readiness signal. For several loading states, pass `ready: async page => { ... }` and await each state inside that function.

`findSettingsControls(page, options?)` takes an immediate snapshot and returns findings without asserting or waiting for readiness. `options.allow` lists selectors and `options.allowLabels` lists regular-expression strings for operational controls the heuristic cannot distinguish, such as a checkbox that turns off one current alarm. `options.additionalTerms` adds app-specific configuration words. Do not use the allowances to exempt settings controls. Move those behind the settings entry.

## App semantics

Use a disposable app instance with synthetic data. Automatic actions can submit forms, delete records, follow links or trigger downloads. Never point this at production or real user content.

The kit discovers visible enabled buttons, editable inputs, selects, textareas, links, summaries, ARIA buttons and contenteditable regions. It uses Playwright's visibility, enabled and editable APIs to exclude inapplicable automatic actions. JSON records those exclusions. Each control starts from a fresh visit to the route and runs repeatedly. `interactions` overrides matching automatic controls and adds explicitly selected custom controls:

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

An element subtree with `data-ui-check-ignore` is excluded. Use this only for a documented intentional exception, such as an animated media surface, never to hide a failing control. For intentional disclosure, set `expectedChanges: ['#details', '#following']` on its interaction. Only those directly matching elements lose geometry checks. Other anchors, control actions and static audits remain active. Navigation and replaced controls restart from the source route for the next repetition, recorded in `resets`. Identical DOM replacement does not fail solely because node identity changes. Audit destination routes separately. Shadow DOM and cross-origin frames need app-owned scenarios.

## Timeouts and reports

Generated tests start with at least 30 seconds. After discovery, the timeout adds 1 second of overhead plus all configured observation waits per control, up to 10 minutes. Set `timeoutMs` for an explicit app budget. Automatic actions have a 5-second Playwright timeout. The named policy lives in `index.mjs`.

Each generated test writes `result.json` even when an action, context setup or screenshot fails. Action failures retain partial findings. Screenshot failures have a separate `screenshotError` field. A successful capture writes `page.png`. Browser cleanup covers context and setup failures.

Shift and error findings include `interactionSelector` for the causing control and `elapsedMs` since that control's observation began.

## Fixture evidence

`npm test` serves seven independent bad/good page pairs from `tests/fixtures.mjs` across the full matrix, covering the six complaint categories with a separate icon-label pair. Each bad page must produce its expected finding, and each good page must have no findings. The responsive bad page fails only where its fixed width exceeds the available CSS viewport. Thirteen isolated regression fixtures cover ordinary app structures. Public Playwright consumer tests cover configuration, larger forms, failure reports and browser cleanup. `test-results/fixtures.json` records every fixture finding and geometry. `test-results/consumers` contains the public runner logs, JSON and captures.

Source: `audit.mjs` implements geometry/error/static checks. `index.mjs` implements discovery, repeated actions, matrix registration and artifacts. `tests/fixtures.test.mjs` defines the acceptance assertions.
