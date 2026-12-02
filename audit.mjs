export const defaults = Object.freeze({
  tolerance: 1, errorDistance: 160, minimumIconGap: 4, maximumColumnWaste: 0.85,
  minimumWasteWidth: 160, tableInset: 24, repetitions: 3, observationMs: 350,
  errorSelector: '[role="alert"],[aria-live="assertive"],[aria-invalid="true"],.error,[data-ui-error]',
  componentSelector: '[data-ui-component],article,fieldset',
});

// This function is serialized by Playwright and runs without Node dependencies.
export function inspectPage(options) {
  const findings = [];
  const add = (check, element, message) => findings.push({check, selector: label(element), message});
  const label = element => element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`;
  const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const ignored = element => element.closest('[data-ui-check-ignore]');
  const rect = element => element.getBoundingClientRect();
  const textRects = element => {
    const boxes = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('svg,[data-ui-icon]') || !visible(node.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      boxes.push(...[...range.getClientRects()].filter(box => box.width && box.height));
    }
    return boxes;
  };
  for (const element of document.body.querySelectorAll('*')) {
    if (!visible(element) || ignored(element)) continue;
    const style = getComputedStyle(element);
    if (element.scrollWidth > element.clientWidth + options.tolerance && element.clientWidth && !['auto', 'scroll'].includes(style.overflowX)) add('text', element, 'Content overflows or is horizontally clipped');
    if (element.scrollHeight > element.clientHeight + options.tolerance && element.clientHeight && ['hidden', 'clip'].includes(style.overflowY)) add('text', element, 'Content is vertically clipped');
    if (['BUTTON', 'P', 'LABEL', 'H1', 'H2', 'H3'].includes(element.tagName) && element.textContent.trim()) {
      const boxes = textRects(element);
      const lines = [];
      for (const box of boxes.toSorted((a,b) => a.top-b.top)) {
        if (!lines.some(line => box.top < line.bottom && box.bottom > line.top)) lines.push(box);
      }
      if (element.tagName === 'BUTTON' && lines.length > 1) add('text', element, 'Button text wraps');
      if (lines.length > 1 && !element.children.length) {
        const text = element.firstChild;
        const words = [...element.textContent.matchAll(/\S+/g)];
        if (text?.nodeType === Node.TEXT_NODE && words.length > 1) {
          const last = words.at(-1);
          const range = document.createRange();
          range.setStart(text, last.index);
          range.setEnd(text, last.index + last[0].length);
          if (Math.abs(range.getBoundingClientRect().top - Math.max(...boxes.map(box => box.top))) <= options.tolerance) {
            const previous = words.at(-2);
            range.setStart(text, previous.index);
            range.setEnd(text, previous.index + previous[0].length);
            if (range.getBoundingClientRect().top < Math.max(...boxes.map(box => box.top)) - options.tolerance) add('text', element, 'Last line contains a single orphan word');
          }
        }
      }
    }
    if (element.matches('svg,[data-ui-icon]')) {
      const parent = element.parentElement;
      for (const node of parent.childNodes) {
        if (node === element || !node.textContent.trim()) continue;
        let boxes;
        if (node.nodeType === Node.TEXT_NODE) {
          const range = document.createRange();
          range.setStart(node,node.textContent.search(/\S/));
          range.setEnd(node,node.textContent.trimEnd().length);
          boxes = [...range.getClientRects()];
        } else if (node.nodeType === Node.ELEMENT_NODE) boxes = textRects(node);
        else continue;
        const icon = rect(element);
        for (const box of boxes) {
          const gap = Math.hypot(Math.max(0,box.left-icon.right,icon.left-box.right),Math.max(0,box.top-icon.bottom,icon.top-box.bottom));
          if (gap < options.minimumIconGap) add('spacing', element, `Icon gap ${gap.toFixed(1)}px is below ${options.minimumIconGap}px`);
        }
      }
    }
  }
  if (document.documentElement.scrollWidth > innerWidth + options.tolerance) add('text', document.documentElement, 'Page overflows viewport');
  for (const table of document.querySelectorAll('table,[role="table"]')) {
    if (!visible(table) || ignored(table)) continue;
    const rows = [...table.querySelectorAll('tr,[role="row"]')];
    const columns = new Map();
    for (const row of rows) [...row.querySelectorAll('th,td,[role="cell"],[role="columnheader"]')].forEach((cell, index) => {
      if (!visible(cell) || ignored(cell) || cell.colSpan > 1 || !cell.textContent.trim()) return;
      const list = columns.get(index) ?? []; list.push(cell); columns.set(index, list);
    });
    for (const cells of columns.values()) {
      const alignment = cell => {
        const style = getComputedStyle(cell);
        return style.textAlign === 'start' ? (style.direction === 'rtl' ? 'right' : 'left') : style.textAlign === 'end' ? (style.direction === 'rtl' ? 'left' : 'right') : style.textAlign;
      };
      const alignments = new Set(cells.map(alignment));
      if (alignments.size > 1) add('alignment', cells[0], 'Column has mixed text alignment');
      const dataCells = cells.filter(cell => !cell.matches('th,[role="columnheader"]'));
      const declared = cells.find(cell => cell.dataset.uiAlign)?.dataset.uiAlign;
      const numeric = dataCells.length && dataCells.every(cell => /^[\s\d.,%+\-−$£€]+$/.test(cell.textContent));
      const expected = declared ?? (numeric ? 'right' : undefined);
      if (expected && cells.some(cell => alignment(cell) !== expected)) add('alignment', cells[0], `Column must align ${expected}`);
      for (const cell of cells) {
        const boxes = textRects(cell);
        const used = boxes.length ? Math.max(...boxes.map(box => box.right)) - Math.min(...boxes.map(box => box.left)) : 0;
        if (rect(cell).width >= options.minimumWasteWidth && used / rect(cell).width < 1 - options.maximumColumnWaste) add('alignment', cell, 'Column gives most of its width to empty space');
      }
    }
    const parent = table.parentElement;
    const inset = rect(table).left - rect(parent).left - parseFloat(getComputedStyle(parent).paddingLeft || 0);
    if (inset > options.tableInset) add('alignment', table, `Table has an unexpected ${inset.toFixed(1)}px inset`);
  }
  for (const list of document.querySelectorAll('ul,ol,[role="list"]')) {
    if (!visible(list) || ignored(list)) continue;
    const items = [...list.children].filter(element => visible(element) && !ignored(element));
    if (items.length > 1 && items.some(item => Math.abs(rect(item).left - rect(items[0]).left) > options.tolerance || Math.abs(rect(item).right - rect(items[0]).right) > options.tolerance)) add('alignment', list, 'List items do not share column edges');
  }
  const groups = new Map();
  for (const component of document.querySelectorAll(options.componentSelector)) {
    if (!visible(component) || ignored(component)) continue;
    const key = component.dataset.uiComponent || `${component.tagName}.${component.className}`;
    const style = getComputedStyle(component);
    const heading = component.querySelector('h1,h2,h3,h4,legend');
    const spacing = ['paddingTop','paddingRight','paddingBottom','paddingLeft'].map(property => parseFloat(style[property]));
    if (heading) spacing.push(rect(heading).top - rect(component).top, rect(heading).left - rect(component).left);
    const baseline = groups.get(key);
    if (baseline && (baseline.length !== spacing.length || baseline.some((value,index) => Math.abs(value - spacing[index]) > options.tolerance))) add('spacing', component, 'Like components have inconsistent padding or title spacing');
    else groups.set(key, spacing);
  }
  return findings;
}

export function startObservation({selector, options, reportBinding}) {
  const control = document.querySelector(selector);
  if (!control) throw new Error(`Control not found: ${selector}`);
  const baseline = new Map();
  const findings = [];
  const pending = [];
  const report = finding => {
    findings.push(finding);
    if (reportBinding) pending.push(window[reportBinding](finding));
  };
  const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const box = element => { const r = element.getBoundingClientRect(); return [r.x + scrollX,r.y + scrollY,r.width,r.height]; };
  for (const element of document.body.querySelectorAll('*')) {
    if (visible(element) && element !== control && !control.contains(element) && !element.closest('[data-ui-check-ignore]')) baseline.set(element, box(element));
  }
  const errorState = element => `${element.textContent}|${element.getAttribute('aria-invalid')}`;
  const initialErrors = new Map([...document.querySelectorAll(options.errorSelector)].filter(visible).map(element => [element,errorState(element)]));
  let active = true;
  const seen = new Set();
  const sample = () => {
    for (const [element, before] of baseline) {
      if (seen.has(element)) continue;
      if (!element.isConnected || !visible(element) || box(element).some((value,index) => Math.abs(value - before[index]) > options.tolerance)) {
        report({check:'shift', selector: element.id ? `#${element.id}` : element.tagName.toLowerCase(), message:`Layout changes while interacting with ${selector}`}); seen.add(element);
      }
    }
    const source = control.getBoundingClientRect();
    for (const error of document.querySelectorAll(options.errorSelector)) {
      if (!visible(error) || initialErrors.get(error) === errorState(error) || seen.has(error)) continue;
      const target = error.getBoundingClientRect();
      const inView = target.top >= 0 && target.bottom <= innerHeight && target.left >= 0 && target.right <= innerWidth;
      const distance = Math.hypot(Math.max(0, source.left-target.right,target.left-source.right), Math.max(0,source.top-target.bottom,target.top-source.bottom));
      if (!inView && distance > options.errorDistance) {
        report({check:'error',selector, message:`Error appears ${distance.toFixed(1)}px from its control outside the viewport`}); seen.add(error);
      }
    }
    if (active) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  window.__uiCheckObservation = {async stop() { active = false; sample(); await Promise.all(pending); return findings; }};
}
