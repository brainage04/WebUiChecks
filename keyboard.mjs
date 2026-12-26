export const keyboardDefaults = Object.freeze({
  ringPadding: 12,
  focusSettleMs: 50,
  activationMs: 250,
  extraTabs: 5,
  maximumActivations: 40,
  scrollSettleMs: 100,
  scrollSettleChecks: 10,
});

const marker = 'data-ui-kbd';

export function inspectKeyboard() {
  const marker = 'data-ui-kbd';
  const label = element => element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`;
  const modal = document.querySelector('dialog:modal');
  const hidden = element => !element.checkVisibility() || !element.getClientRects().length || getComputedStyle(element).visibility === 'hidden' || element.closest('[inert],[data-ui-check-ignore]') || (modal && !modal.contains(element));
  const nativeSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,iframe,audio[controls],video[controls],[contenteditable=""],[contenteditable="true"]';
  const composite = '[role="tablist"],[role="radiogroup"],[role="menu"],[role="menubar"],[role="listbox"],[role="toolbar"],[role="grid"],[role="tree"],[role="treegrid"]';
  const findings = [];
  const add = (element, message) => findings.push({check: 'keyboard', selector: label(element), message});
  const radioStop = element => {
    if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) return true;
    const group = [...(element.form ?? document).querySelectorAll('input[type="radio"]')].filter(item => item.name === element.name && !item.disabled && !hidden(item));
    return (group.find(item => item.checked) ?? group[0]) === element;
  };
  const tabbable = [];
  const named = [];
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
      if (element.tabIndex >= 0) named.push({key: index, selector: label(element)});
      if (element.tabIndex >= 0 && radioStop(element)) tabbable.push({key: index, selector: label(element), tag: element.tagName.toLowerCase()});
      if (element.tabIndex < 0 && native && !element.closest(composite) && !element.hasAttribute('aria-hidden')) add(element, 'Control is removed from the tab order (tabindex="-1")');
      if (Number(attribute) > 0) add(element, `Positive tabindex="${attribute}" reorders keyboard navigation`);
      if (!native && !element.getAttribute('role') && !element.closest(composite)) add(element, `Focusable <${element.tagName.toLowerCase()}> has no role; use a real button, link or input`);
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
  return {tabbable, named, findings};
}

export function readFocus() {
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return {body: true};
  const rect = active.getBoundingClientRect();
  const visible = getComputedStyle(active).visibility !== 'hidden' && rect.width >= 1 && rect.height >= 1;
  // A hidden input shows its focus on its label.
  const name = rect.width <= 1 && rect.height <= 1 ? active.labels?.[0]?.getBoundingClientRect() : undefined;
  const shown = name ?? rect;
  const centerX = Math.min(Math.max(rect.left + rect.width / 2, 0), innerWidth - 1);
  const centerY = Math.min(Math.max(rect.top + rect.height / 2, 0), innerHeight - 1);
  const top = document.elementFromPoint(centerX, centerY);
  const covered = !!top && top !== active && !active.contains(top) && !top.contains(active) && ![...active.labels ?? []].some(name => name.contains(top));
  const label = active.id ? `#${active.id}` : `${active.tagName.toLowerCase()}${active.className && typeof active.className === 'string' ? `.${active.className.trim().split(/\s+/).join('.')}` : ''}`;
  return {
    body: false, key: active.getAttribute('data-ui-kbd'), selector: label, tag: active.tagName.toLowerCase(),
    rect: {x: shown.x, y: shown.y, width: shown.width, height: shown.height},
    visible, viewport: {width: innerWidth, height: innerHeight},
    inViewport: rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth,
    obscured: covered,
    obscuredBy: covered ? (top.id ? `#${top.id}` : top.tagName.toLowerCase()) : undefined,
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

// Cards that stand side by side are read one after the other, so focus goes back up into the next one.
function nextColumn(page, from, to, rtl) {
  return page.evaluate(([from, to, rtl]) => {
    const last = document.querySelector(`[data-ui-kbd="${from}"]`), next = document.querySelector(`[data-ui-kbd="${to}"]`);
    if (!last || !next) return false;
    let common = last;
    while (!common.contains(next)) common = common.parentElement;
    const block = element => [...common.children].find(child => child.contains(element));
    const a = block(last)?.getBoundingClientRect(), b = block(next)?.getBoundingClientRect();
    return !!a && !!b && (rtl ? b.right <= a.left : b.left >= a.right) && b.top < a.bottom && b.bottom > a.top;
  }, [from, to, rtl]);
}

export async function auditKeyboard(page, {baseURL, route, setup, keyboard, ux = false, result}) {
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
  for (const control of info.named) {
    const target = page.locator(`[${marker}="${control.key}"]`);
    if (await target.evaluate(element => element.matches('iframe'))) continue;
    const first = (await target.ariaSnapshot()).split('\n')[0];
    if (!/^- (generic|text)\b/.test(first) && !/^- \S+ "/.test(first)) findings.push({check: 'keyboard', selector: control.selector, message: 'Control has no accessible name'});
  }
  const expected = new Set(info.tabbable.map(stop => String(stop.key)));
  result.keyboard = {expectedStops: info.tabbable.length, stops: [], activated: []};
  const seen = new Set();
  let previous;
  let lost = 0;
  let inheritedFocus = !(await page.evaluate(readFocus)).body;
  const limit = info.tabbable.length + options.extraTabs;
  for (let press = 0; press < limit + lost; press++) {
    await page.keyboard.press('Tab');
    let state = await page.evaluate(readFocus);
    // Tab can start a smooth scroll, and a control that is still moving is not where it was read.
    for (let wait = 0; wait < options.scrollSettleChecks && !state.body; wait++) {
      const before = state;
      await page.waitForTimeout(options.scrollSettleMs);
      state = await page.evaluate(readFocus);
      if (state.body || state.visible && state.inViewport && state.key === before.key && state.rect.x === before.rect.x && state.rect.y === before.rect.y) break;
    }
    if (state.body && inheritedFocus && !seen.size) {
      inheritedFocus = false;
      lost--;
      continue;
    }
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
    if (ux) {
      const stop = await target.evaluate(el => {
        // A link that wraps starts on its first line, and its bounding box starts at the next line's left edge.
        const box = el.getClientRects()[0] ?? el.getBoundingClientRect();
        const tips = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
          .map(id => document.getElementById(id)).filter(node => node?.matches('[role="tooltip"]'));
        return {x:box.left+scrollX,y:box.top+scrollY,width:box.width,height:box.height,
          rtl:getComputedStyle(el).direction === 'rtl',fixed:getComputedStyle(el).position === 'fixed',
          missingTip:tips.some(tip => !tip.checkVisibility({opacityProperty:true,visibilityProperty:true}))};
      });
      const positions = result.keyboard.positions ??= [];
      const last = positions.at(-1);
      if (last && !last.fixed && !stop.fixed && last.rtl === stop.rtl) {
        const backwards = stop.rtl ? stop.x >= last.x+last.width : stop.x+stop.width <= last.x;
        if ((stop.y+stop.height <= last.y && !await nextColumn(page,last.key,state.key,stop.rtl)) || (backwards && stop.y < last.y+last.height)) findings.push({check:'focus-order',selector:state.selector,message:`Tab moves backwards from ${last.selector}`});
      }
      positions.push({selector:state.selector,key:state.key,...stop});
      if (stop.missingTip) findings.push({check:'tooltip',selector:state.selector,message:'Described tooltip is hidden on keyboard focus'});
    }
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
    const detailsOpen = () => control.evaluate(element => element.matches('summary') ? element.parentElement.open : undefined);
    await control.focus();
    const url = page.url();
    const before = await page.evaluate(readDialogs);
    const detailsBefore = await detailsOpen();
    const advertised = await control.getAttribute('aria-haspopup');
    const expandedBefore = await control.getAttribute('aria-expanded');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(options.activationMs);
    result.keyboard.activated.push(description);
    if (page.url() !== url) continue;
    const after = await page.evaluate(readDialogs);
    const expandedAfter = await control.count() ? await control.getAttribute('aria-expanded') : null;
    if (expandedBefore !== null && expandedAfter === expandedBefore) {
      findings.push({check: 'keyboard', selector: description, message: `aria-expanded stays "${expandedBefore}" when Enter is pressed`});
    }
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
        for (let press = 0; press < dialog.focusableCount + 2; press++) {
          await page.keyboard.press('Tab');
          const state = await page.evaluate(readDialogs);
          const current = state.dialogs.find(candidate => candidate.selector === dialog.selector);
          if (current && !current.containsFocus && !state.activeBody) {
            findings.push({check: 'keyboard', selector: dialog.selector, message: 'Tab leaves the modal dialog while it is open'});
            break;
          }
        }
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
    if (!opened.length && advertised !== null && advertised !== 'false' && expandedAfter === 'true') {
      if (ux && ['menu','true','listbox'].includes(advertised)) {
        const menuState = () => page.evaluate(() => {
          const active = document.activeElement;
          const item = document.getElementById(active.getAttribute('aria-activedescendant')) ?? active;
          const menu = item.closest('[role="menu"],[role="listbox"]');
          if (!menu) return null;
          const items = [...menu.querySelectorAll('[role^="menuitem"],[role="option"]')].filter(el => el.checkVisibility({visibilityProperty:true}) && !el.matches(':disabled,[aria-disabled="true"]'));
          return {index:items.indexOf(item),count:items.length,multi:menu.getAttribute('aria-multiselectable') === 'true',
            delayed:item.getAnimations().some(animation => animation instanceof CSSTransition && animation.effect.getTiming().duration > 0)};
        });
        const beforeArrow = await menuState();
        await page.keyboard.press('ArrowDown');
        const next = await menuState();
        if (!next || next.index < 0 || (next.count > 1 && next.index === beforeArrow?.index && next.index < next.count-1)) findings.push({check:'menu',selector:description,message:'ArrowDown does not move to a menu item'});
        if (next?.delayed) findings.push({check:'menu-motion',selector:description,message:'Keyboard highlight transitions after ArrowDown'});
        if (next?.multi && next.count > 1 && next.index >= 0) {
          await page.keyboard.press('Space');
          if (await menuState()) {
            await page.keyboard.press(next.index ? 'ArrowUp' : 'ArrowDown');
            await page.keyboard.press('Space');
          }
          if (!await menuState()) findings.push({check:'multi-select',selector:description,message:'Multi-select closed during selection'});
        }
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(options.activationMs);
      if (await control.getAttribute('aria-expanded') === 'true') findings.push({check: 'keyboard', selector: description, message: 'Escape does not close the popup'});
      else if (ux && !await control.evaluate(el => el === document.activeElement)) findings.push({check:'menu-focus',selector:description,message:'Escape did not return focus to the trigger'});
    }
  }
  return result;
}
