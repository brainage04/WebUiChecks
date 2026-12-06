import {expect} from '@playwright/test';

const controlSelector = 'button,input:not([type="hidden"]),select,textarea,a[href],summary,[role="button"],[role="switch"],[role="checkbox"],[role="link"]';
const escapeTerm = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const defaultTerms = [
  'settings?','preferences?','options?','config(?:uration)?','directory','folder','path','server','host','endpoint',
  'token','api[- ]?key','credentials?','password','username','account','sync','backend',
];
const entryExpression = /^(?:[⚙\uFE0F\s]*(?:settings|preferences|options)[⚙\uFE0F\s]*|(?:open|show|go to)\s+(?:settings|preferences|options))$/i;

export async function findSettingsControls(page, options = {}) {
  const terms = [...defaultTerms,...(options.additionalTerms ?? []).map(escapeTerm)];
  const entries = await page.getByRole('button',{name:entryExpression})
    .or(page.getByRole('link',{name:entryExpression})).elementHandles();
  try {
    return await page.evaluate(({controlSelector,terms,allow,allowLabels,entries}) => {
    const termExpression = new RegExp(`(?:^|[^a-z0-9])(${terms.join('|')})(?:[^a-z0-9]|$)`,'i');
    const allowExpressions = allowLabels.map(pattern => new RegExp(pattern,'i'));
    const textOf = element => {
      if (element?.querySelector('textarea')) {
        const walker = document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let text = '';
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement.closest('textarea') || getComputedStyle(node.parentElement).visibility !== 'visible') continue;
          range.selectNodeContents(node);
          if (range.getClientRects().length) text += node.textContent;
        }
        return text.replace(/\s+/g,' ').trim();
      }
      return (element?.innerText ?? element?.textContent ?? '').replace(/\s+/g,' ').trim();
    };
    const visible = element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const labelsFor = element => {
      const parts = [];
      const aria = element.getAttribute('aria-label');
      if (aria) parts.push(aria);
      for (const id of (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)) {
        const label = document.getElementById(id);
        if (label) parts.push(textOf(label));
      }
      if (element.id) {
        for (const label of document.querySelectorAll(`label[for="${CSS.escape(element.id)}"]`)) parts.push(textOf(label));
      }
      const wrapping = element.closest('label');
      if (wrapping) parts.push(textOf(wrapping));
      if (element.tagName !== 'TEXTAREA') parts.push(textOf(element));
      if (element.tagName === 'INPUT' && ['button','submit','reset'].includes(element.type)) parts.push(element.value);
      for (const attribute of ['placeholder','title']) {
        const value = element.getAttribute(attribute);
        if (value) parts.push(value);
      }
      for (const attribute of ['name','id','data-testid','data-test-id','data-test']) {
        const value = element.getAttribute(attribute);
        if (value) parts.push(value.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2'));
      }
      return [...new Set(parts.filter(Boolean).map(part => part.replace(/\s+/g,' ').trim()))];
    };
    const cssPath = element => {
      if (element.id) return `#${CSS.escape(element.id)}`;
      const tag = element.tagName.toLowerCase();
      const parent = element.parentElement;
      if (!parent) return tag;
      const siblings = [...parent.children].filter(child => child.tagName === element.tagName);
      const suffix = siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(element) + 1})` : '';
      return `${cssPath(parent)}>${tag}${suffix}`;
    };
    const findings = [];
    for (const element of document.querySelectorAll(controlSelector)) {
      if (!visible(element) || element.closest('[data-ui-check-ignore]')) continue;
      const labels = labelsFor(element);
      const label = labels.find(Boolean) ?? '';
      if (allowExpressions.some(expression => expression.test(label))) continue;
      if (allow.some(selector => element.matches(selector))) continue;
      const role = (element.getAttribute('role') ?? '').toLowerCase();
      if (entries.includes(element)) continue;
      const haystack = labels.join(' ');
      const term = haystack.match(termExpression);
      const type = element.getAttribute('type') ?? '';
      const toggle = role === 'switch' || role === 'checkbox' || type === 'checkbox';
      let reason;
      if (type === 'password') reason = 'credential input';
      else if (term) reason = `configuration term "${term[1]}"`;
      else if (toggle) reason = 'persistent toggle control';
      if (reason) findings.push({
        selector:cssPath(element),tag:element.tagName.toLowerCase(),type,role,label,
        testId:element.getAttribute('data-testid') ?? element.getAttribute('data-test-id') ?? element.getAttribute('data-test') ?? undefined,
        reason,
      });
    }
    return findings;
  },{
    controlSelector,
    terms,
    allow:options.allow ?? [],
    allowLabels:options.allowLabels ?? [],
    entries,
  });
  } finally {
    await Promise.all(entries.map(entry => entry.dispose()));
  }
}

export async function expectNoSettingsControls(page, options = {}) {
  if (typeof options.ready === 'function') await options.ready(page);
  else if (options.ready && typeof options.ready.waitFor === 'function') await options.ready.waitFor({state:'visible'});
  else throw new TypeError('expectNoSettingsControls requires ready: an app-ready locator or async function');
  const findings = await findSettingsControls(page,options);
  expect(findings,`main screen contains settings controls:\n${JSON.stringify(findings,null,2)}`).toEqual([]);
}
