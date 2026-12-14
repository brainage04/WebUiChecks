export const keyboardDefaults = Object.freeze({
  // Pixels around the focused control compared against its unfocused rendering.
  ringPadding: 12,
  // Time for a focus transition to finish before the focused rendering is captured.
  focusSettleMs: 50,
  // Time after pressing Enter or Space before the result is read.
  activationMs: 250,
  // Tab presses beyond the number of expected stops, to detect elements the scan did not predict.
  extraTabs: 5,
  // Upper bound on controls that are activated with the keyboard per route.
  maximumActivations: 40,
});

const marker = 'data-ui-kbd';

// Serialized by Playwright. Marks every candidate with data-ui-kbd="<ordinal>" and returns the static findings.
export function inspectKeyboard() {
  const marker = 'data-ui-kbd';
  const label = element => element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`;
  const hidden = element => !element.getClientRects().length || getComputedStyle(element).visibility === 'hidden' || element.closest('[inert],[data-ui-check-ignore]');
  const nativeSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,iframe,audio[controls],video[controls],[contenteditable=""],[contenteditable="true"]';
  const composite = '[role="tablist"],[role="radiogroup"],[role="menu"],[role="menubar"],[role="listbox"],[role="toolbar"],[role="grid"],[role="tree"],[role="treegrid"]';
  const findings = [];
  const add = (element, message) => findings.push({check: 'keyboard', selector: label(element), message});
  const name = element => {
    const text = value => value?.replace(/\s+/g, ' ').trim();
    const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ');
    if (text(element.getAttribute('aria-label')) || text(labelled)) return true;
    if (element.labels && [...element.labels].some(item => text(item.textContent))) return true;
    if (element instanceof HTMLInputElement && ['submit', 'button', 'reset'].includes(element.type) && text(element.value)) return true;
    if (element instanceof HTMLInputElement && element.type === 'image' && text(element.alt)) return true;
    if (text(element.textContent)) return true;
    if ([...element.querySelectorAll('img[alt],svg title,[aria-label]')].some(item => text(item.getAttribute('alt') ?? item.getAttribute('aria-label') ?? item.textContent))) return true;
    return !!(text(element.getAttribute('title')) || text(element.getAttribute('placeholder')));
  };
  const radioStop = element => {
    if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) return true;
    const group = [...(element.form ?? document).querySelectorAll('input[type="radio"]')].filter(item => item.name === element.name && !item.disabled && !hidden(item));
    return (group.find(item => item.checked) ?? group[0]) === element;
  };
  const tabbable = [];
  let ordinal = 0;
  for (const element of document.body.querySelectorAll('*')) {
    element.removeAttribute(marker);
    if (hidden(element)) continue;
    const native = element.matches(nativeSelector) && !element.matches(':disabled');
    const attribute = element.getAttribute('tabindex');
    const focusable = native || (attribute !== null && Number.isInteger(Number(attribute)));
    if (focusable) {
      const index = ordinal++;
      element.setAttribute(marker, String(index));
      if (element.tabIndex >= 0 && radioStop(element)) tabbable.push({key: index, selector: label(element), tag: element.tagName.toLowerCase()});
      if (element.tabIndex < 0 && native && !element.closest(composite) && !element.hasAttribute('aria-hidden')) add(element, 'Control is removed from the tab order (tabindex="-1")');
      if (Number(attribute) > 0) add(element, `Positive tabindex="${attribute}" reorders keyboard navigation`);
      if (!native && !element.getAttribute('role') && !element.closest(composite)) add(element, `Focusable <${element.tagName.toLowerCase()}> has no role; use a real button, link or input`);
      if (element.tabIndex >= 0 && !name(element) && !element.matches('iframe') && !(element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type) && element.closest('label'))) add(element, 'Control has no accessible name');
    }
  }
  const hasFocusable = element => element.matches(`${nativeSelector},[tabindex]`) || element.querySelector(`${nativeSelector},[tabindex]`) || element.closest(`${nativeSelector},[tabindex]`);
  for (const element of document.body.querySelectorAll('*')) {
    if (hidden(element) || element.matches('label,option,html,body') || getComputedStyle(element).cursor !== 'pointer' || hasFocusable(element)) continue;
    if (element.parentElement && getComputedStyle(element.parentElement).cursor === 'pointer') continue;
    if (!element.textContent.trim() && !element.querySelector('svg,img') && !element.getBoundingClientRect().width) continue;
    if (element.closest('label') || element.matches('[role="option"],[role="tab"],[role="menuitem"],[role="treeitem"],[role="gridcell"]')) continue;
    add(element, 'Clickable element cannot be reached with the keyboard');
  }
  return {tabbable, findings};
}

// Reads the focused element inside the page. Positions are viewport CSS pixels.
export function readFocus() {
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return {body: true};
  const rect = active.getBoundingClientRect();
  const visible = getComputedStyle(active).visibility !== 'hidden' && rect.width >= 1 && rect.height >= 1;
  const centerX = Math.min(Math.max(rect.left + rect.width / 2, 0), innerWidth - 1);
  const centerY = Math.min(Math.max(rect.top + rect.height / 2, 0), innerHeight - 1);
  const top = document.elementFromPoint(centerX, centerY);
  const label = active.id ? `#${active.id}` : `${active.tagName.toLowerCase()}${active.className && typeof active.className === 'string' ? `.${active.className.trim().split(/\s+/).join('.')}` : ''}`;
  return {
    body: false, key: active.getAttribute('data-ui-kbd'), selector: label, tag: active.tagName.toLowerCase(),
    rect: {x: rect.x, y: rect.y, width: rect.width, height: rect.height},
    visible, viewport: {width: innerWidth, height: innerHeight},
    inViewport: rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth,
    obscured: !!top && top !== active && !active.contains(top) && !top.contains(active),
    obscuredBy: top && top !== active && !active.contains(top) && !top.contains(active) ? (top.id ? `#${top.id}` : top.tagName.toLowerCase()) : undefined,
  };
}

export function readDialogs() {
  const dialogs = [...document.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]')].filter(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  const active = document.activeElement;
  return {
    dialogs: dialogs.map((element, index) => ({index, selector: element.id ? `#${element.id}` : element.tagName.toLowerCase(), modal: element.matches(':modal') || element.getAttribute('aria-modal') === 'true', containsFocus: element.contains(active), focusableCount: element.querySelectorAll('a[href],button,input,select,textarea,[tabindex]').length})),
    activeKey: active?.getAttribute?.('data-ui-kbd') ?? null,
    activeBody: !active || active === document.body || active === document.documentElement,
  };
}

function clipAround(state, padding) {
  const x = Math.max(0, Math.floor(state.rect.x - padding));
  const y = Math.max(0, Math.floor(state.rect.y - padding));
  const right = Math.min(state.viewport.width, Math.ceil(state.rect.x + state.rect.width + padding));
  const bottom = Math.min(state.viewport.height, Math.ceil(state.rect.y + state.rect.height + padding));
  return {x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y)};
}

export async function auditKeyboard(page, {baseURL, route, setup, keyboard, result}) {
  const options = {...keyboardDefaults, ...Object.fromEntries(Object.entries(keyboard ?? {}).filter(([, value]) => value !== undefined))};
  const findings = result.findings;
  const load = async () => {
    await page.goto(new URL(route, baseURL).href);
    await setup?.(page, route);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  };
  await load();
  const info = await page.evaluate(inspectKeyboard);
  findings.push(...info.findings);
  const expected = new Set(info.tabbable.map(stop => String(stop.key)));
  result.keyboard = {expectedStops: info.tabbable.length, stops: [], activated: []};
  const seen = new Set();
  let previous;
  let lost = 0;
  const limit = info.tabbable.length + options.extraTabs;
  for (let press = 0; press < limit + lost; press++) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate(readFocus);
    if (state.body) {
      if (seen.size >= expected.size) break;
      findings.push({check: 'keyboard', selector: previous ?? 'document', message: `Focus is lost after ${previous ?? 'the start of the page'}: Tab moved focus to the page body before ${expected.size - seen.size} control(s) were reached`});
      previous = undefined;
      if (++lost > 2) break;
      continue;
    }
    const id = state.key ?? `unmarked:${state.selector}`;
    if (seen.has(id)) {
      if (seen.size < expected.size) {
        const missing = info.tabbable.filter(stop => !seen.has(String(stop.key))).map(stop => stop.selector);
        findings.push({check: 'keyboard', selector: state.selector, message: `Focus is trapped: Tab cycles through ${seen.size} control(s) and never reaches ${missing.join(', ')}`});
      }
      break;
    }
    seen.add(id);
    previous = state.selector;
    result.keyboard.stops.push(state.selector);
    if (!state.visible || !state.inViewport) {
      findings.push({check: 'keyboard', selector: state.selector, message: state.visible ? 'Focused control is outside the viewport' : 'Focused control has no visible box'});
      continue;
    }
    if (state.obscured) {
      findings.push({check: 'keyboard', selector: state.selector, message: `Focused control is covered by ${state.obscuredBy}`});
      continue;
    }
    if (state.key === null) continue;
    await page.waitForTimeout(options.focusSettleMs);
    const clip = clipAround(state, options.ringPadding);
    const focused = await page.screenshot({clip, animations: 'disabled'});
    const target = page.locator(`[${marker}="${state.key}"]`);
    await target.evaluate(element => element.blur());
    const unfocused = await page.screenshot({clip, animations: 'disabled'});
    await target.evaluate(element => element.focus({preventScroll: true}));
    if (focused.equals(unfocused)) findings.push({check: 'keyboard', selector: state.selector, message: 'Focused control looks the same as when it is not focused (no visible focus indicator)'});
  }
  for (const stop of info.tabbable) {
    if (!seen.has(String(stop.key)) && !findings.some(finding => finding.message.startsWith('Focus is trapped') && finding.message.includes(stop.selector))) {
      findings.push({check: 'keyboard', selector: stop.selector, message: 'Control is in the tab order but Tab never reaches it'});
    }
  }

  const candidates = await page.evaluate(max => [...document.querySelectorAll('[data-ui-kbd]')]
    .filter(element => element.tabIndex >= 0 && element.matches('button,summary,input[type="submit"],input[type="button"],[role="button"],[aria-haspopup],[aria-expanded]'))
    .slice(0, max).map(element => element.getAttribute('data-ui-kbd')), options.maximumActivations);
  for (const key of candidates) {
    await load();
    await page.evaluate(inspectKeyboard);
    const control = page.locator(`[${marker}="${key}"]`);
    if (await control.count() !== 1) continue;
    const description = await control.evaluate(element => element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`);
    const detailsOpen = () => control.evaluate(element => element.closest('details')?.open);
    await control.focus();
    const url = page.url();
    const before = await page.evaluate(readDialogs);
    const detailsBefore = await detailsOpen();
    const popup = await control.getAttribute('aria-haspopup') !== null;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(options.activationMs);
    result.keyboard.activated.push(description);
    if (page.url() !== url) continue;
    const after = await page.evaluate(readDialogs);
    const opened = after.dialogs.filter(dialog => !before.dialogs.some(old => old.selector === dialog.selector));
    if (detailsBefore !== undefined && await control.count() && await detailsOpen() === detailsBefore) {
      findings.push({check: 'keyboard', selector: description, message: 'Disclosure does not toggle when Enter is pressed'});
    }
    if (after.activeBody && !opened.length) {
      findings.push({check: 'keyboard', selector: description, message: 'Focus is lost after activating the control with Enter'});
      continue;
    }
    for (const dialog of opened) {
      if (!dialog.containsFocus) findings.push({check: 'keyboard', selector: description, message: `${dialog.selector} opened but focus stayed outside it`});
      else if (dialog.modal) {
        for (let press = 0; press < dialog.focusableCount + 2; press++) await page.keyboard.press('Tab');
        const state = await page.evaluate(readDialogs);
        const trapped = state.dialogs.find(candidate => candidate.selector === dialog.selector);
        if (trapped && !trapped.containsFocus && !state.activeBody) findings.push({check: 'keyboard', selector: dialog.selector, message: 'Tab leaves the modal dialog while it is open'});
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(options.activationMs);
      const closed = await page.evaluate(readDialogs);
      if (closed.dialogs.some(candidate => candidate.selector === dialog.selector)) {
        if (dialog.modal) findings.push({check: 'keyboard', selector: dialog.selector, message: 'Escape does not close the dialog'});
      } else if (closed.activeBody || closed.activeKey !== key) {
        findings.push({check: 'keyboard', selector: description, message: 'Focus does not return to the control that opened the dialog'});
      }
    }
    if (popup && await control.count() && await control.getAttribute('aria-expanded') === 'true') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(options.activationMs);
      if (await control.getAttribute('aria-expanded') === 'true') findings.push({check: 'keyboard', selector: description, message: 'Escape does not close the popup'});
    }
  }
  return result;
}
