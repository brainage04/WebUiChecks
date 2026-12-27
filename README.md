# Web UI checks

A framework-agnostic Playwright kit for local or CI dev servers. It writes local JSON and PNG artifacts. It does not upload results.

## Install

Install `@playwright/test` and this Git dependency in your app's development dependencies:

```sh
npm install --save-dev @playwright/test git+https://github.com/brainage04/WebUiChecks.git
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

## Static sites

A site that builds to `dist` and has a `preview` script needs two files. `playwright.config.ts` serves the built site:

```ts
export { default } from '@brainage04/web-ui-checks/static-site';
```

`tests/site.ui.ts` registers every check, with `ux: true`, on every built page. Pages that only redirect are left out:

```ts
import { checkStaticSite } from '@brainage04/web-ui-checks/static-site';

checkStaticSite();
```

Build the site, then run `CHROMIUM_PATH="$(command -v chromium)" npx playwright test`. `checkStaticSite` takes `interactions`, `expectedChanges`, `setup` and `directory` (default `dist`). `builtRoutes(directory)` returns the same list of pages for a config of your own.

## Checks

| Complaint | Check | Configuration |
| --- | --- | --- |
| Layout jumps | Animation-frame bounding boxes around repeated control actions, including the triggering control's outer bounds and transient loading states | `tolerance`, `repetitions`, `observationMs`, interaction `expectedChanges` |
| Remote errors | Newly visible errors must be within `errorDistance` CSS pixels of the triggering control or fully in the viewport | `errorSelector`, `errorDistance` |
| Overlap | Two controls, a control and other text, or two texts may not share more than `tolerance` pixels on both axes. The same goes for siblings in the page flow that have a background, border, shadow or picture. Menus and notes with a ground of their own, sticky elements, labels and buttons in the padding of a field, and an empty link over a whole card pass | `tolerance`, `data-ui-overlap` |
| Alignment and wasted width | Every cell stands under its column's header. Table columns share rendered alignment edges and normalized CSS alignment. Numeric columns align right unless `data-ui-align` declares an alternative. Logical columns respect spans. A cell with no other cell of its row beside it, as in rows stacked on a narrow screen, belongs to no column. List items share edges. Excessive unused column width and table inset fail | `maximumColumnWaste`, `minimumWasteWidth`, `tableInset` |
| Spacing | Like component groups share padding, title offsets and title-to-content gaps. Icons have space from adjacent labels, including wrapped icons and labels | `componentSelector`, `minimumIconGap` |
| Component layout | With `ux: true`, the kit compares padding and margins across axes on components and elements marked `data-ui-spacing`. It skips automatic margins and one-sided spacing. | `componentSelector`, `tolerance` |
| Label and value | With `ux: true`, a label and value on one line of a `data-ui-pair` element are at least three of the label's word spaces apart. A value that wraps below its label passes. | `pairGapSpaces` |
| Touch size | With `ux: true`, the control or an associated label must measure at least 44 CSS pixels on both axes. This check applies even when no other target is nearby. A link inside a sentence is exempt, as in WCAG 2.2 criterion 2.5.5. | `uxTargetMinimum` |
| Text | A page wider than its window, also when the overflow is hidden, words and controls cut off where the page cannot scroll to them, horizontal overflow, clipped vertical content, multiline buttons and single-word final lines fail | `tolerance` |
| Touch targets | In touch geometries, controls smaller than `touchTargetMinimum` CSS pixels (WCAG 2.2 criterion 2.5.8, 24) fail when another target lies within a 24 px circle around them. Inline links inside text are exempt | `touchTargetMinimum` |
| Load shift | Every route loads on the DevTools 3G preset with the cache disabled, at desktop and phone size. Cumulative Layout Shift above `load.shiftThreshold` (0.1) fails and names the moved elements | `load` |
| Load errors | The same loads fail on failed requests, HTTP 4xx/5xx responses, uncaught errors and console errors | `load` |
| Keyboard | Tab walks the page. Focus lost, trapped, skipped, covered, outside the viewport or without a visible indicator fails, as do click targets without a keyboard path, positive `tabindex`, role-less focusable elements and controls with no accessible name. Up to `keyboard.maximumActivations` buttons, summaries and popup triggers are then activated with Enter: focus loss, dialogs that do not take or return focus, modals that Tab leaves or Escape does not close, disclosures that do not toggle and `aria-expanded` that does not change fail | `keyboard` |
| Reflow | The layout, error, spacing and text checks run in every matrix geometry, and the touch check in every touch geometry. The default is ten desktop/phone, zoom and density combinations. Load and keyboard run once per width, height and input type, at zoom 1 and the lowest device scale | `matrix` |

Defaults live in `audit.mjs` and `index.mjs`. The default matrix combines desktop 1280 × 900 at 100%, 200% and 400% with phone 390 × 844, each at device scale 1 and 2, and adds desktop 1280 × 800 and 1600 × 900 at 100% and device scale 1. Zoom is a reflow emulation: viewport CSS dimensions divide by the zoom factor, and device scale multiplies by it. It does not manipulate browser chrome zoom. It exercises the corresponding available CSS space and pixel density, rather than browser zoom-specific APIs or resolution media queries.

## Touch, load and keyboard

Phone geometries in the default matrix set `touch: true`. Their browser context uses `hasTouch` and `isMobile`, automatic click interactions use `tap`, and the touch-target check runs. Add `touch: true` to your own matrix entries to get the same.

`defineUiChecks` also registers a `load` test and a `keyboard` test for each route. Each runs once per width, height and input type, at zoom 1 and the lowest device scale. Configure or disable them:

```js
defineUiChecks({
  baseURL, routes,
  load: {settleMs: 1500, shiftThreshold: 0.1},   // or false
  keyboard: {maximumActivations: 40},            // or false
});
```

The load test uses `network: network3G` by default (latency 2000 ms, 400 kbit/s down and up, the Chrome DevTools "3G" preset in `front_end/core/sdk/NetworkManager.ts`). It disables the cache through the DevTools protocol, scrolls the page to trigger lazy content, waits `settleMs` and reads `layout-shift` entries. The score is the largest session window. It ignores `hadRecentInput` because Chromium sets that flag for every shift in an `isMobile` context even when no input happened. Chromium applies the throttle to the local server too, so each load takes at least a few seconds. Loads of pages with large resources need a higher `loadTimeoutMs`.

The keyboard test presses Tab from the top of the page. The accessible-name check uses Playwright's `ariaSnapshot`. Real focusable elements are required: the check does not guess at JavaScript click handlers, except that an element with `cursor: pointer` and no focusable ancestor or descendant is reported. The focus indicator check screenshots the focused control and the same control after `blur()`. The two must differ within `ringPadding` pixels. Use `setup` to open menus or dialogs that the tab pass must cover. In the load test `setup` runs after the shift measurement, so it never changes the score. With a native modal dialog open, only controls inside it are expected. Activation presses Enter on real controls, so run it against a disposable instance.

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

A control that opens a modal dialog is pressed again after Escape closes the dialog. Custom scenarios must use real page controls. `setup: async (page, route) => { ... }` runs after each route load and before discovery, for opening a dialog or preparing a form. Add scenarios for controls revealed by dialogs and menus, server validation, successful submissions, and business-specific states. Generic fill data does not guarantee each app's validation or submit branch executes. Color and file inputs require a suitable custom/upload interaction. Increase `observationMs` to cover the app's longest loading state.

Mark repeated components with `data-ui-component="card"`. The same name establishes the spacing group. `errorSelector` must include the app's errors when it does not use alert/invalid semantics or `.error`. A newly visible error or changed error text is checked. A distant error is accepted when fully visible, as required by the proximity-or-viewport contract. Numeric columns default to right alignment, including their headers. A cell's `data-ui-align` declares an intentional column alignment. Wasted-width and orphan-word rules are heuristics. Configure thresholds to the app's design contract rather than silently accepting findings.

Set `ux: true` to compare shared roles against the first route at each viewport. Put an example of each shared role on that route. Give each element you want to track across widths a unique `data-ui-measure` name. The kit compares that page with the page one CSS pixel wider. A navigation starts a new comparison.

Mark a line that shows a name and a value as two columns with `data-ui-pair`. Its last child element is the value and the text before that is the label. Leave a sentence such as "Posted: 3 December" unmarked, because one space is right there.

Use `data-ui-row` for controls that share a height and gap, `data-ui-column` for items that share edges and `data-ui-grid="2:1"` for a grid whose first column should be twice as wide as its second. Leave the grid value empty to check wrapping alone.

Text that an ellipsis or `line-clamp` cuts passes when a `title`, or a `role="tooltip"` element named by `aria-describedby`, holds the whole text. The ellipsis must be on the box whose own text it cuts: text in a block, inline-block, flex or grid child is still reported.

Mark an element that is meant to lie over its neighbours, such as a picture in a stack of avatars, with `data-ui-overlap`. Its own content is still checked. Findings on overlap, cut text, page width and cells off their column name one element by an exact selector and give the boxes in CSS pixels from the window's top left corner.

An element subtree with `data-ui-check-ignore` is excluded. Use this only for a documented intentional exception, such as an animated media surface, never to hide a failing control. For intentional disclosure, set `expectedChanges: ['#details', '#following']` on its interaction. Only those directly matching elements lose geometry checks. A top-level `expectedChanges` list names elements that change by themselves, such as a progress message. An entry `{controls: '#amount', changes: ['.rows *']}` in it allows those changes only for the controls its selector matches. A `summary` needs no entry: its `details`, the elements around it and what follows may grow or move down, and nothing else may. Other anchors, control actions and static audits remain active. Navigation and replaced controls restart from the source route for the next repetition, recorded in `resets`. Identical DOM replacement does not fail solely because node identity changes. A link to another site gets an empty answer, so the kit never loads that site. A link to a page in `routes` is followed once and its page is checked by its own test. Audit other destination routes separately. Shadow DOM and cross-origin frames need app-owned scenarios.

## Timeouts and reports

Generated tests start with at least 60 seconds, which covers a cold browser start on a CI runner. After discovery, the timeout adds 4 seconds of overhead, the page's own load time with its `setup`, and all configured observation waits per control, up to 10 minutes. Set `timeoutMs` for an explicit app budget. Automatic actions have a 5-second Playwright timeout. The named policy lives in `index.mjs`.

Each generated test writes `result.json` even when an action, context setup or screenshot fails. Action failures retain partial findings. Screenshot failures have a separate `screenshotError` field. A successful capture writes `page.png`. Browser cleanup covers context and setup failures.

Shift and error findings include `interactionSelector` for the causing control and `elapsedMs` since that control's observation began.

## Fixture evidence

`tests/interaction.test.mjs` adds bad/good pairs for load shift (late image, late banner), load errors, touch targets and twelve keyboard cases, and asserts that the 3G throttle applies and that touch contexts activate controls with a tap.

`npm test` serves seven independent bad/good page pairs from `tests/fixtures.mjs` across the full matrix, covering the six complaint categories with a separate icon-label pair. Each bad page must produce its expected finding, and each good page must have no findings. The responsive bad page fails only where its fixed width exceeds the available CSS viewport. Thirteen isolated regression fixtures cover ordinary app structures. Public Playwright consumer tests cover configuration, larger forms, failure reports and browser cleanup. `test-results/fixtures.json` records every fixture finding and geometry. `test-results/consumers` contains the public runner logs, JSON and captures.

Source: `audit.mjs` implements geometry/error/static checks. `index.mjs` implements discovery, repeated actions, matrix registration and artifacts. `tests/fixtures.test.mjs` defines the acceptance assertions.
