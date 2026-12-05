import {expect} from '@playwright/test';

const controlSelector = 'button,input:not([type="hidden"]),select,textarea,a[href],summary,[role="button"],[role="switch"],[role="checkbox"],[role="link"]';
const escapeTerm = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const defaultTerms = [
  'settings?','preferences?','options?','config(?:uration)?','directory','folder','path','server','host','endpoint',
  'token','api[- ]?key','credentials?','password','username','account','sync','backend',
];

export async function findSettingsControls(page, options = {}) {
  const terms = [...defaultTerms,...(options.additionalTerms ?? []).map(escapeTerm)];
  return page.evaluate(({controlSelector,terms,allow,allowLabels}) => {
    const termExpression = new RegExp(`(?:^|[^a-z0-9])(${terms.join('|')})(?:[^a-z0-9]|$)`,'i');
    const allowExpressions = allowLabels.map(pattern => new RegExp(pattern,'i'));
    const entryExpression = /^(?:[⚙\uFE0F\s]*(?:settings|preferences|options)[⚙\uFE0F\s]*|(?:open|show|go to)\s+(?:settings|preferences|options))$/i;
    const textOf = element => (element?.innerText ?? element?.textContent ?? '').replace(/\s+/g,' ').trim();
    const implicitRole = element => {
      const tag = element.tagName.toLowerCase();
      if (tag === 'button' || tag === 'summary') return 'button';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'a') return 'link';
      if (tag === 'input') {
        if (element.type === 'checkbox') return 'checkbox';
        if (element.type === 'radio') return 'radio';
        if (element.type === 'range') return 'slider';
        return 'textbox';
      }
      return '';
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
      parts.push(textOf(element));
      for (const attribute of ['value','placeholder','title','name','id','data-testid','data-test-id','data-test']) {
        const value = element.getAttribute(attribute);
        if (value) parts.push(value);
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
      const explicitRole = element.getAttribute('role');
      const role = (explicitRole || implicitRole(element)).toLowerCase();
      if ((role === 'button' || role === 'link') && entryExpression.test(label)) continue;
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
  });
}

export async function expectNoSettingsControls(page, options = {}) {
  const findings = await findSettingsControls(page,options);
  expect(findings,`main screen contains settings controls:\n${JSON.stringify(findings,null,2)}`).toEqual([]);
}
