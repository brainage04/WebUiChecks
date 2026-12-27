export const defaults = Object.freeze({
  tolerance: 1, errorDistance: 160, minimumIconGap: 4, maximumColumnWaste: 0.85,
  minimumWasteWidth: 160, tableInset: 24, repetitions: 3, observationMs: 350,
  // WCAG 2.2 success criterion 2.5.8 Target Size (Minimum), level AA.
  touchTargetMinimum: 24,
  uxTargetMinimum: 44,
  // Thomas's starting value for the gap between a label and its value, in word spaces.
  pairGapSpaces: 3,
  // Visually hidden text (the .sr-only pattern) is one pixel square and clipped on purpose.
  visuallyHiddenSize: 1,
  errorSelector: '[role="alert"],[aria-live="assertive"],[aria-invalid="true"],.error,[data-ui-error]',
  componentSelector: '[data-ui-component],article,fieldset',
});

// This function is serialized by Playwright and runs without Node dependencies.
export function inspectPage(options) {
  const findings = [];
  const excerptLength = 60;
  const controlSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="tab"],[role="option"],[role="menuitem"]';
  const add = (check, element, message, selector = label(element)) => {
    const text = (element.innerText ?? '').trim().replace(/\s+/g,' ').slice(0,excerptLength);
    findings.push({check, selector, message, ...(text && {text})});
  };
  const label = element => element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}`;
  // The box that cuts a text of its own lines with an ellipsis: https://drafts.csswg.org/css-overflow-3/#text-overflow
  const drawsEllipsis = ({display,textOverflow,overflowX}) => textOverflow === 'ellipsis' && overflowX !== 'visible' && !/flex|grid/.test(display);
  const ellipsisOf = node => {
    let owner = node.parentElement;
    while (['inline','contents'].includes(getComputedStyle(owner).display)) owner = owner.parentElement;
    return drawsEllipsis(getComputedStyle(owner)) ? owner : undefined;
  };
  const startsLine = (atom, owner) => {
    const range = document.createRange();
    let before;
    const visit = parent => {
      for (const node of parent.childNodes) {
        if (node === atom) return true;
        if (node.nodeType === Node.TEXT_NODE) {
          const start = getComputedStyle(parent).whiteSpace.startsWith('pre') ? node.data.lastIndexOf('\n') + 1 : 0;
          if (start) before = undefined;
          range.setStart(node,start);
          range.setEnd(node,node.length);
          if ([...range.getClientRects()].some(box => box.width)) before = node;
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const {display,position,float} = getComputedStyle(node);
          if (display === 'none' || ['absolute','fixed'].includes(position) || float !== 'none') continue;
          if (node.localName === 'br') before = undefined;
          else if (display === 'contents' || display === 'inline' && node.hasChildNodes()) { if (visit(node)) return true; }
          else if (!display.startsWith('inline')) before = undefined;
          else if ([...node.getClientRects()].some(box => box.width)) before = node;
        }
      }
      return false;
    };
    visit(owner);
    if (!before) return true;
    // https://drafts.csswg.org/css-text-3/#line-breaking: the nearest common ancestor says whether the line breaks between two boxes.
    let shared = before.parentElement;
    while (!shared.contains(atom)) shared = shared.parentElement;
    return !['nowrap','pre'].includes(getComputedStyle(shared).whiteSpace);
  };
  const tooltip = element => {
    const words = text => text.trim().replace(/\s+/g,' ');
    const described = element.closest('[aria-describedby]');
    const tips = [element.closest('[title]')?.title,...(described?.getAttribute('aria-describedby').split(/\s+/) ?? []).map(id => document.getElementById(id)?.closest('[role="tooltip"]')?.textContent)];
    return tips.some(tip => tip && words(tip).includes(words(element.textContent)));
  };
  // A selector that matches this element alone, for a finding on one of many like elements.
  const exact = element => {
    const steps = [];
    for (let current = element; current !== document.documentElement; current = current.parentElement) {
      const named = current.id ? `#${CSS.escape(current.id)}` : [current.localName,...current.classList].map(part => CSS.escape(part)).join('.');
      if (document.querySelectorAll(named).length === 1) return [named,...steps].join(' > ');
      steps.unshift(`${current.localName}:nth-child(${[...current.parentElement.children].indexOf(current)+1})`);
    }
    return ['html',...steps].join(' > ');
  };
  const px = value => String(Math.round(value * 10) / 10);
  const place = box => `${px(box.left)},${px(box.top)} to ${px(box.right)},${px(box.bottom)}`;
  const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const ignored = element => element.closest('[data-ui-check-ignore]');
  const rect = element => element.getBoundingClientRect();
  const readAloudOnly = element => {
    for (let current = element; current && current !== document.body; current = current.parentElement) {
      if (current.offsetWidth <= options.visuallyHiddenSize && current.offsetHeight <= options.visuallyHiddenSize && getComputedStyle(current).overflow !== 'visible') return true;
    }
    return false;
  };
  const clientBox = element => {
    const bounds = rect(element);
    const scaleX = element.offsetWidth ? bounds.width / element.offsetWidth : 1;
    const scaleY = element.offsetHeight ? bounds.height / element.offsetHeight : 1;
    const left = bounds.left + element.clientLeft * scaleX;
    const top = bounds.top + element.clientTop * scaleY;
    return {left, top, right:left + element.clientWidth * scaleX, bottom:top + element.clientHeight * scaleY};
  };
  const textRects = (element, table, forIcon = false) => {
    const boxes = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('svg,[data-ui-icon]') || ignored(node.parentElement) || !visible(node.parentElement) || readAloudOnly(node.parentElement)) continue;
      if (table && node.parentElement.closest('table,[role="table"]') !== table) continue;
      const range = document.createRange();
      if (!forIcon) {
        range.selectNodeContents(node);
        boxes.push(...[...range.getClientRects()].filter(box => box.width && box.height).map(box => Object.assign(box,{node})));
        continue;
      }
      range.setStart(node,node.textContent.search(/\S/));
      range.setEnd(node,node.textContent.trimEnd().length);
      let left = -Infinity, top = -Infinity, right = Infinity, bottom = Infinity;
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === 'inline' || style.display === 'contents' || style.overflow === 'visible') continue;
        const clip = clientBox(parent);
        if (style.overflowX !== 'visible') {
          left = Math.max(left,clip.left);
          right = Math.min(right,clip.right);
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top,clip.top);
          bottom = Math.min(bottom,clip.bottom);
        }
      }
      for (const box of range.getClientRects()) {
        const clipped = {left:Math.max(left,box.left),right:Math.min(right,box.right),top:Math.max(top,box.top),bottom:Math.min(bottom,box.bottom)};
        if (clipped.right > clipped.left && clipped.bottom > clipped.top) boxes.push(clipped);
      }
    }
    return boxes;
  };
  const textLines = boxes => {
    const lines = [];
    for (const box of boxes.toSorted((a,b) => a.top-b.top)) {
      if (!lines.some(line => box.top < line.bottom && box.bottom > line.top)) lines.push(box);
    }
    return lines;
  };
  for (const element of document.body.querySelectorAll('*')) {
    if (!visible(element) || ignored(element)) continue;
    if (element.offsetWidth <= options.visuallyHiddenSize && element.offsetHeight <= options.visuallyHiddenSize) continue;
    const style = getComputedStyle(element);
    const overflowX = element.scrollWidth > element.clientWidth + options.tolerance && element.clientWidth && !['auto', 'scroll'].includes(style.overflowX);
    const overflowY = element.scrollHeight > element.clientHeight + options.tolerance && element.clientHeight && ['hidden', 'clip'].includes(style.overflowY);
    let boxes, lines, clamped = false;
    if (overflowX || overflowY) {
      const {left,top,right,bottom} = clientBox(element);
      boxes = textRects(element);
      if (overflowX) {
        const box = boxes.find(box => (box.left < left - options.tolerance || box.right > right + options.tolerance) && !(ellipsisOf(box.node) === element && tooltip(element)));
        if (box) add('text', element, `Text overflows horizontally and needs ${element.scrollWidth}px in ${element.clientWidth}px: ${place(box)} leaves ${place({left,top,right,bottom})}. Widen or wrap it, or cut it with an ellipsis and give the whole text in a title`, exact(element));
      }
      const limit = Number(style.webkitLineClamp);
      if (overflowY && limit && style.webkitBoxOrient === 'vertical' && ['flow-root','inline-block'].includes(style.display)) {
        lines = textLines(boxes);
        const scale = (bottom - top) / element.clientHeight;
        const contentBottom = bottom - parseFloat(style.paddingBottom) * scale;
        clamped = lines.length > limit && lines[0].top >= top - options.tolerance &&
          lines[limit-1].bottom <= contentBottom + options.tolerance && lines[limit].top >= contentBottom - options.tolerance;
      }
      if (overflowY && !(clamped && tooltip(element))) {
        const box = boxes.find(box => box.top < top - options.tolerance || box.bottom > bottom + options.tolerance);
        if (box) add('text', element, `Text is cut off vertically and needs ${element.scrollHeight}px in ${element.clientHeight}px: ${place(box)} leaves ${place({left,top,right,bottom})}`, exact(element));
      }
    }
    if (['BUTTON', 'P', 'LABEL', 'H1', 'H2', 'H3'].includes(element.tagName) && element.textContent.trim()) {
      boxes ??= textRects(element);
      lines ??= textLines(boxes);
      if (element.tagName === 'BUTTON' && lines.length > 1) add('text', element, 'Button text wraps');
      if (lines.length > 1 && !clamped) {
        const nodes = [];
        let text = '';
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!visible(node.parentElement) || ignored(node.parentElement) || node.parentElement.closest('svg,[data-ui-icon]') || readAloudOnly(node.parentElement)) continue;
          nodes.push({node, start: text.length, end: text.length + node.textContent.length});
          text += node.textContent;
        }
        // A separator between two facts is no word.
        const words = [...text.matchAll(/\S*[\p{L}\p{N}]\S*/gu)].slice(-2);
        if (words.length === 2) {
          const wordBoxes = words.map(word => {
            const start = nodes.find(part => part.end > word.index);
            const endOffset = word.index + word[0].length;
            const end = nodes.find(part => part.end >= endOffset);
            const range = document.createRange();
            range.setStart(start.node, word.index - start.start);
            range.setEnd(end.node, endOffset - end.start);
            return [...range.getClientRects()].filter(box => box.width && box.height);
          });
          const lastTop = Math.max(...boxes.map(box => box.top));
          const pen = document.createElement('canvas').getContext('2d');
          pen.font = style.font;
          pen.letterSpacing = style.letterSpacing;
          const together = wordBoxes.flat().reduce((sum,box) => sum + box.width,pen.measureText(text.slice(words[0].index + words[0][0].length,words[1].index).replace(/\s+/g,' ')).width);
          let holder = nodes.find(part => part.end > words[1].index).node.parentElement;
          while (holder !== element && getComputedStyle(holder).display.startsWith('inline')) holder = holder.parentElement;
          const inner = getComputedStyle(holder);
          const room = holder.clientWidth ? holder.clientWidth - parseFloat(inner.paddingLeft) - parseFloat(inner.paddingRight) : Infinity;
          if (together <= room - options.tolerance && wordBoxes[1].some(box => Math.abs(box.top - lastTop) <= options.tolerance) && wordBoxes[0].length && wordBoxes[0].every(box => box.top < lastTop - options.tolerance)) add('text', element, 'Last line contains a single orphan word');
        }
      }
    }
    if (element.matches('svg,[data-ui-icon]')) {
      let container = element.parentElement;
      while (container && container !== document.body) {
        const display = getComputedStyle(container).display;
        const inlineChildren = [...container.children].every(child => getComputedStyle(child).display.startsWith('inline'));
        if ((container === element.parentElement || container.matches('button,a,label,[role="button"]') || display.startsWith('inline') || ['flex','grid'].includes(display) || inlineChildren) && textRects(container).length) break;
        container = container.parentElement;
      }
      if (!container || container === document.body) continue;
      const icon = rect(element);
      for (const box of textRects(container,undefined,true)) {
        const gap = Math.hypot(Math.max(0,box.left-icon.right,icon.left-box.right),Math.max(0,box.top-icon.bottom,icon.top-box.bottom));
        if (gap < options.minimumIconGap) add('spacing', element, `Icon gap ${gap.toFixed(1)}px is below ${options.minimumIconGap}px`);
      }
    }
  }
  checkPageWidth();
  checkOverlaps();
  for (const table of document.querySelectorAll('table,[role="table"]')) {
    if (!visible(table) || ignored(table)) continue;
    const tableSelector = 'table,[role="table"]';
    const rowSelector = 'tr,[role="row"]';
    const rows = [...table.querySelectorAll(rowSelector)].filter(row => row.closest(tableSelector) === table);
    const columns = new Map();
    const placed = new Map();
    const occupied = [];
    // The cells of a row that wraps lie on a grid, which gives them their width.
    const wrapped = new Set();
    rows.forEach((row, rowIndex) => {
      const cells = [...row.querySelectorAll('th,td,[role="cell"],[role="columnheader"],[role="rowheader"]')].filter(cell => cell.closest(rowSelector) === row && cell.closest(tableSelector) === table);
      const shown = cells.filter(visible);
      const boxes = shown.filter(cell => !ignored(cell) && !readAloudOnly(cell)).map(rect).filter(box => box.height > options.tolerance);
      if (Math.max(...boxes.map(box => box.top)) >= Math.min(...boxes.map(box => box.bottom)) - options.tolerance) shown.forEach(cell => wrapped.add(cell));
      const isInLine = cell => shown.length === 1 || shown.some(other => other !== cell && rect(cell).top < rect(other).bottom && rect(cell).bottom > rect(other).top);
      let column = 0;
      for (const cell of cells) {
        const columnSpan = Math.max(1, cell.colSpan || Number(cell.getAttribute('aria-colspan')) || 1);
        const remainingGroupRows = cell.rowSpan === 0 ? rows.slice(rowIndex).filter(candidate => candidate.parentElement === row.parentElement).length : 1;
        const rowSpan = cell.rowSpan === 0 ? remainingGroupRows : Math.max(1, cell.rowSpan || Number(cell.getAttribute('aria-rowspan')) || 1);
        const declaredColumn = Number(cell.getAttribute('aria-colindex'));
        if (declaredColumn > 0) column = declaredColumn - 1;
        while (Array.from({length: columnSpan}, (_, offset) => occupied[rowIndex]?.has(column + offset)).some(Boolean)) column++;
        for (let offset = 0; offset < rowSpan && rowIndex + offset < rows.length && rows[rowIndex + offset].parentElement === row.parentElement; offset++) {
          const slots = occupied[rowIndex + offset] ?? new Set();
          for (let index = 0; index < columnSpan; index++) slots.add(column + index);
          occupied[rowIndex + offset] = slots;
        }
        if (columnSpan === 1 && visible(cell) && isInLine(cell) && !ignored(cell) && !readAloudOnly(cell)) {
          for (const group of cell.textContent.trim() ? [placed,columns] : [placed]) {
            const list = group.get(column) ?? [];
            list.push(cell);
            group.set(column, list);
          }
        }
        column += columnSpan;
      }
    });
    const alignment = cell => {
      const style = getComputedStyle(cell);
      return style.textAlign === 'start' ? (style.direction === 'rtl' ? 'right' : 'left') : style.textAlign === 'end' ? (style.direction === 'rtl' ? 'left' : 'right') : style.textAlign;
    };
    for (const cells of placed.values()) {
      const header = cells.find(cell => cell.matches('th,[role="columnheader"]'));
      if (!header) continue;
      const edge = alignment(header), from = rect(header);
      const offset = cell => {
        const to = rect(cell);
        return edge === 'right' ? to.right - from.right : edge === 'center' ? (to.left + to.right - from.left - from.right) / 2 : to.left - from.left;
      };
      const off = cells.find(cell => Math.abs(offset(cell)) > options.tolerance);
      if (off) add('alignment', off, `Cell is off its column by ${px(Math.abs(offset(off)))}px: ${place(rect(off))} under the header ${exact(header)} at ${place(from)}. Give the header and the rows the same columns`, exact(off));
    }
    for (const cells of columns.values()) {
      const alignments = new Set(cells.map(alignment));
      if (alignments.size > 1) add('alignment', cells[0], 'Column has mixed text alignment');
      const dataCells = cells.filter(cell => !cell.matches('th,[role="columnheader"]'));
      const declared = cells.find(cell => cell.dataset.uiAlign)?.dataset.uiAlign;
      const numeric = dataCells.length && dataCells.every(cell => /^[\s\d.,%+\-−$£€]+$/.test(cell.textContent));
      const expected = declared ?? (numeric ? 'right' : undefined);
      if (expected && cells.some(cell => alignment(cell) !== expected)) add('alignment', cells[0], `Column must align ${expected}`);
      const contents = cells.map(cell => {
        const boxes = textRects(cell, table);
        // A list starts at its marker, which stands left of its text.
        const lists = [...cell.querySelectorAll('ul,ol')].filter(visible).map(rect);
        const left = boxes.length ? Math.min(...[...boxes,...lists].map(box => box.left)) : 0;
        const right = boxes.length ? Math.max(...boxes.map(box => box.right)) : 0;
        return {cell, boxes, left, right, used: right - left};
      }).filter(content => content.boxes.length);
      for (const aligned of ['left','right','center']) {
        const edges = contents.filter(content => alignment(content.cell) === aligned)
          .map(({cell,boxes,left,right}) => ({cell,box:{left,right,top:Math.min(...boxes.map(box => box.top)),bottom:Math.max(...boxes.map(box => box.bottom))},at:aligned === 'left' ? left : aligned === 'right' ? right : (left + right) / 2}))
          .toSorted((a,b) => a.at - b.at);
        if (edges.length < 2 || edges.at(-1).at - edges[0].at <= options.tolerance) continue;
        const [first,last] = [edges[0],edges.at(-1)], median = edges[Math.floor(edges.length / 2)].at;
        const [off,peer] = median - first.at > last.at - median ? [first,last] : [last,first];
        add('alignment', off.cell, `Column text does not share its ${aligned} edge: ${exact(off.cell)} at ${place(off.box)} is ${px(last.at - first.at)}px from ${exact(peer.cell)} at ${place(peer.box)}`, exact(off.cell));
      }
      const necessaryWidth = Math.max(0, ...cells.map(cell => {
        const boxes = textRects(cell);
        return boxes.length ? Math.max(...boxes.map(box => box.right)) - Math.min(...boxes.map(box => box.left)) : 0;
      }));
      const width = Math.min(...cells.map(cell => rect(cell).width));
      if (!cells.some(cell => wrapped.has(cell)) && width >= options.minimumWasteWidth && necessaryWidth / width < 1 - options.maximumColumnWaste) add('alignment', cells[0], 'Column gives most of its width to empty space');
    }
    const parent = table.parentElement;
    const inset = rect(table).left - rect(parent).left - parseFloat(getComputedStyle(parent).paddingLeft || 0);
    if (inset > options.tableInset) add('alignment', table, `Table has an unexpected ${inset.toFixed(1)}px inset`);
  }
  for (const list of document.querySelectorAll('ul,ol,[role="list"]')) {
    if (!visible(list) || ignored(list)) continue;
    const items = [...list.children].filter(element => visible(element) && !ignored(element));
    const sideBySide = items.some((item,index) => index && rect(item).top < rect(items[index-1]).bottom - options.tolerance);
    if (items.length > 1 && !sideBySide && items.some(item => Math.abs(rect(item).left - rect(items[0]).left) > options.tolerance || Math.abs(rect(item).right - rect(items[0]).right) > options.tolerance)) add('alignment', list, 'List items do not share column edges');
  }
  const groups = new Map();
  for (const component of document.querySelectorAll(options.componentSelector)) {
    if (!visible(component) || ignored(component)) continue;
    const key = component.dataset.uiComponent || `${component.tagName}.${component.className}`;
    const style = getComputedStyle(component);
    const heading = component.querySelector('h1,h2,h3,h4,legend');
    const spacing = ['paddingTop','paddingRight','paddingBottom','paddingLeft'].map(property => parseFloat(style[property]));
    if (heading) {
      // The title's place counts from the box that pads it: a picture above that box may have any height.
      let frame = heading.parentElement;
      while (frame !== component && !parseFloat(getComputedStyle(frame).paddingTop)) frame = frame.parentElement;
      const layout = getComputedStyle(frame);
      const centred = layout.display === 'flex' && layout.flexDirection === 'column' ? layout.justifyContent.includes('center') : layout.display === 'grid' && layout.alignContent.includes('center');
      const contents = document.createRange();
      contents.selectNodeContents(frame);
      const middle = box => (box.top + box.bottom) / 2;
      spacing.push(centred ? middle(contents.getBoundingClientRect()) - middle(rect(frame)) : rect(heading).top - rect(frame).top, rect(heading).left - rect(component).left);
      let following = heading;
      let content;
      while (following && following !== component && !content) {
        for (let sibling = following.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
          if (visible(sibling) && !ignored(sibling) && rect(sibling).top >= rect(heading).bottom - options.tolerance) { content = sibling; break; }
        }
        following = following.parentElement;
      }
      if (content) spacing.push(rect(content).top - rect(heading).bottom);
    }
    const baseline = groups.get(key);
    if (baseline && (baseline.length !== spacing.length || baseline.some((value,index) => Math.abs(value - spacing[index]) > options.tolerance))) add('spacing', component, 'Like components have inconsistent padding or title spacing');
    else groups.set(key, spacing);
  }
  if (options.touch) {
    const targetSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[tabindex]:not([tabindex^="-"])';
    const union = boxes => {
      const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top));
      return {left, top, right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom))};
    };
    const inSentence = link => {
      const flow = element => { let block = element; while (block && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement; return block; };
      const rendered = node => { const range = document.createRange(); range.selectNodeContents(node); return range.getClientRects().length > 0 && node.parentElement.checkVisibility({opacityProperty: true, visibilityProperty: true}); };
      const block = flow(link.parentElement);
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.textContent.trim() && !node.parentElement.closest(targetSelector) && flow(node.parentElement) === block && rendered(node)) return true;
      }
      return false;
    };
    const targets = [];
    for (const element of document.querySelectorAll(targetSelector)) {
      if (!visible(element) && !(element instanceof HTMLInputElement && element.labels?.length)) continue;
      if (ignored(element) || element.matches(':disabled')) continue;
      if (element.matches('a[href]') && getComputedStyle(element).display === 'inline' && inSentence(element)) continue;
      const boxes = [rect(element), ...(element instanceof HTMLInputElement ? [...element.labels ?? []].filter(visible).map(rect) : [])].filter(box => box.width && box.height);
      if (boxes.length) targets.push({element, box: union(boxes)});
    }
    const minimum = options.touchTargetMinimum;
    const small = targets.filter(({box}) => box.right - box.left < minimum || box.bottom - box.top < minimum);
    const center = ({box}) => ({x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2});
    const related = (a, b) => a.element.contains(b.element) || b.element.contains(a.element);
    for (const target of small) {
      const {x, y} = center(target);
      const crowded = targets.some(other => {
        if (other === target || related(target, other)) return false;
        const dx = Math.max(other.box.left - x, 0, x - other.box.right), dy = Math.max(other.box.top - y, 0, y - other.box.bottom);
        if (Math.hypot(dx, dy) < minimum / 2) return true;
        return small.includes(other) && Math.hypot(center(other).x - x, center(other).y - y) < minimum;
      });
      if (crowded) add('touch', target.element, `Touch target ${(target.box.right - target.box.left).toFixed(0)}x${(target.box.bottom - target.box.top).toFixed(0)}px is below ${minimum}x${minimum}px and has no free ${minimum}px circle around it`);
    }
  }
  return findings;

  function clippingParent(element, {position} = getComputedStyle(element)) {
    return position === 'absolute' || position === 'fixed' ? element.offsetParent : element.parentElement;
  }
  function visibleContents(element) {
    const style = getComputedStyle(element);
    if (style.display !== 'contents' || style.visibility !== 'visible') return false;
    let parent = element.parentElement;
    while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement;
    return parent?.checkVisibility({opacityProperty:true});
  }
  // What an element's own box and its ancestors' leave to see of its content.
  function shownArea(element) {
    const area = {left:-Infinity,top:-Infinity,right:Infinity,bottom:Infinity};
    for (let current = element; current && current !== document.body && current !== document.documentElement;) {
      const style = getComputedStyle(current);
      if (style.display !== 'inline' && style.display !== 'contents') {
        const box = clientBox(current);
        if (style.overflowX !== 'visible') { area.left = Math.max(area.left,box.left); area.right = Math.min(area.right,box.right); }
        if (style.overflowY !== 'visible') { area.top = Math.max(area.top,box.top); area.bottom = Math.min(area.bottom,box.bottom); }
      }
      current = clippingParent(current,style);
    }
    return area;
  }
  // Nothing of a line that ends in an ellipsis is drawn in the padding after it, also where the ellipsis is no excuse.
  function shownTextArea(node) {
    let area = shownArea(node.parentElement), isOnLine = true, atom;
    for (let owner = node.parentElement; owner; owner = owner.parentElement) {
      const style = getComputedStyle(owner);
      // The first box on a line is cut hard: https://drafts.csswg.org/css-overflow-3/#text-overflow
      if (isOnLine && drawsEllipsis(style) && !(atom && startsLine(atom,owner))) {
        const box = clientBox(owner);
        area = common(area,{top:-Infinity,bottom:Infinity,left:box.left + parseFloat(style.paddingLeft),right:box.right - parseFloat(style.paddingRight)});
      }
      if (['absolute','fixed'].includes(style.position)) break;
      if (style.display !== 'inline' && style.display !== 'contents') {
        isOnLine = style.display.startsWith('inline-');
        atom = isOnLine ? owner : undefined;
      }
    }
    return area;
  }
  function common(a, b) {
    return {left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};
  }
  function isLarge(box) {
    return box.right - box.left > options.tolerance && box.bottom - box.top > options.tolerance;
  }

  function checkPageWidth() {
    const root = document.documentElement;
    const bodyScrolls = [root,document.body].every(element => getComputedStyle(element).overflowX !== 'visible');
    // A phone's innerWidth grows with a page that is too wide.
    const page = [root,...(bodyScrolls ? [document.body] : [])].find(element => element.scrollWidth > element.clientWidth + options.tolerance);
    const isRtl = getComputedStyle(root).direction === 'rtl';
    const range = document.createRange();
    let widest = {excess:options.tolerance}, widestIgnored = false;
    for (const element of document.body.querySelectorAll('*')) {
      if (!visible(element) && !visibleContents(element)) continue;
      const own = rect(element);
      const words = [], texts = [];
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.data.trim()) continue;
        range.selectNodeContents(node);
        words.push(range.getBoundingClientRect());
        texts.push(common(words.at(-1),shownTextArea(node)));
      }
      const isControl = element.matches(controlSelector);
      if (!page && !isControl && !words.length) continue;
      const whole = common(own,shownArea(clippingParent(element)));
      let holder = element;
      while (holder && getComputedStyle(holder).position !== 'fixed') holder = holder.parentElement;
      const scrolled = holder ? 0 : scrollX;
      const cuts = (isControl ? [whole,...texts] : texts).filter(isLarge).flatMap(box => {
        const left = -box.left - scrolled, right = box.right + scrolled - root.clientWidth, width = box.right - box.left;
        return [{edge:'left',by:left,reachable:isRtl && !holder},{edge:'right',by:right,reachable:!isRtl && !holder}].filter(({by,reachable}) => !reachable && by > options.tolerance && by < width - options.tolerance);
      }).toSorted((a,b) => b.by - a.by);
      if (cuts.length && !ignored(element) && !readAloudOnly(element)) add('text', element, `${exact(element)} at ${place(own)} is cut off by ${px(cuts[0].by)}px at the ${cuts[0].edge} edge of the window, where the page cannot scroll`, exact(element));
      if (!page || holder) continue;
      for (const [box,shown] of [[own,whole],...words.map((box,index) => [box,texts[index]])]) {
        const excess = isRtl ? -shown.left - scrollX : shown.right + scrollX - page.clientWidth;
        if (excess <= widest.excess) continue;
        if (ignored(element)) widestIgnored = true;
        else widest = {excess,element,box};
      }
    }
    if (!page) return;
    const size = `Page is ${page.scrollWidth}px wide in a ${page.clientWidth}px window`;
    if (!widest.element && !widestIgnored) add('text', page, size);
    else if (widest.element) add('text', widest.element, `${size}: ${exact(widest.element)} at ${place(widest.box)} is the widest. Let it shrink or wrap, or let its own box scroll`, exact(widest.element));
  }

  function checkOverlaps() {
    const fieldSelector = 'input,select,textarea';
    const shown = (element, text = false) => (element.checkVisibility({opacityProperty:true,visibilityProperty:true}) || text && visibleContents(element)) && !ignored(element) && !readAloudOnly(element);
    const hasGround = style => style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' || style.backdropFilter !== 'none';
    const isPainted = (element, style) => element.matches('img,video,canvas,svg') || hasGround(style) || style.boxShadow !== 'none' || ['Top','Right','Bottom','Left'].some(side => parseFloat(style[`border${side}Width`]));
    // The boxes of inline content are as high as its font, also where its lines stand closer together.
    const onLine = (box, style, padding = 0) => {
      const line = parseFloat(style.lineHeight) + padding;
      const cut = Math.max(0,(box.bottom - box.top - line) / 2 || 0);
      return {left:box.left,right:box.right,top:box.top + cut,bottom:box.bottom - cut};
    };
    const pieces = (node, boxes, area) => boxes.map(box => common(box,area)).filter(box => isLarge(box) && box.right + scrollX > 0 && box.bottom + scrollY > 0).map(box => ({node,box}));
    const elementPieces = (element, style) => {
      const boxes = [...element.getClientRects()];
      // Padding without a ground only makes a link easier to hit.
      const frame = !isPainted(element,style) ? 0 : ['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'].reduce((sum,side) => sum + parseFloat(style[side]),0);
      return pieces(element,style.display === 'inline' ? boxes.map(box => onLine(box,style,frame)) : boxes,shownArea(clippingParent(element,style)));
    };
    const reported = new Map();
    const report = (a, b, overlap, [left, right]) => {
      if (b.node.compareDocumentPosition(a.node) & Node.DOCUMENT_POSITION_FOLLOWING) return report(b,a,overlap,[right,left]);
      if (reported.get(left)?.has(right) || reported.get(right)?.has(left)) return;
      reported.set(left,(reported.get(left) ?? new Set()).add(right));
      const owner = ({node}) => node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      add('overlap', owner(a), `${exact(owner(a))} overlaps ${exact(owner(b))} by ${px(overlap.right - overlap.left)} × ${px(overlap.bottom - overlap.top)}px: ${place(a.box)} and ${place(b.box)}. Move them apart, or mark an intended overlap with data-ui-overlap`, exact(owner(a)));
    };
    // Calls back for every two pieces that share more than the tolerance.
    const sweep = (items, visit) => {
      let open = [];
      for (const item of items.toSorted((a,b) => a.box.top - b.box.top)) {
        open = open.filter(other => other.box.bottom - item.box.top > options.tolerance);
        for (const other of open) {
          const overlap = common(item.box,other.box);
          if (item.node !== other.node && isLarge(overlap)) visit(other,item,overlap);
        }
        open.push(item);
      }
    };

    const siblings = parent => [...parent.children].flatMap(child => getComputedStyle(child).display === 'contents' ? siblings(child) : [child]);
    for (const parent of [document.body,...document.body.querySelectorAll('*')]) {
      if (parent.childElementCount < 2 || parent.closest('svg')) continue;
      const boxes = siblings(parent).flatMap(element => {
        const style = getComputedStyle(element);
        const inFlow = ['static','relative'].includes(style.position) && style.float === 'none' && !element.matches('col,colgroup');
        return inFlow && !element.hasAttribute('data-ui-overlap') && shown(element) && isPainted(element,style) ? elementPieces(element,style) : [];
      });
      const isPlaced = ({node}) => { const {gridRowStart,gridColumnStart} = getComputedStyle(node); return gridRowStart !== 'auto' && gridColumnStart !== 'auto'; };
      const isGrid = getComputedStyle(parent).display.endsWith('grid');
      sweep(boxes,(a,b,overlap) => { if (!isGrid || !isPlaced(a) || !isPlaced(b)) report(a,b,overlap,[a.node,b.node]); });
    }

    const items = [...document.body.querySelectorAll(controlSelector)]
      .filter(control => !control.closest('svg') && shown(control)).flatMap(control => elementPieces(control,getComputedStyle(control)));
    const walker = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode, element = node.parentElement;
      if (!node.data.trim() || element.closest('svg,select,textarea') || !shown(element,true)) continue;
      range.setStart(node,node.data.search(/\S/));
      range.setEnd(node,node.data.trimEnd().length);
      const style = getComputedStyle(element);
      items.push(...pieces(node,[...range.getClientRects()].map(box => onLine(box,style)),shownTextArea(node)));
    }
    // How the side of an overlap below the shared ancestor is laid out.
    const layerOf = (node, ancestor) => {
      const layer = {position:'static',covers:false,declared:false,branch:node};
      for (let current = node; current !== ancestor; current = current.parentNode) {
        layer.branch = current;
        if (current.nodeType === Node.TEXT_NODE) continue;
        const style = getComputedStyle(current);
        layer.declared ||= current.hasAttribute('data-ui-overlap');
        // A control's own ground does not make it a menu or a note that lies over the page.
        if (current !== node) layer.covers ||= hasGround(style);
        for (const position of ['sticky','fixed','absolute']) if (style.position === position && layer.position !== 'sticky' && layer.position !== 'fixed') layer.position = position;
      }
      return layer;
    };
    sweep(items,(a,b,overlap) => {
      if (a.node.contains(b.node) || b.node.contains(a.node)) return;
      let ancestor = a.node.parentNode;
      while (!ancestor.contains(b.node)) ancestor = ancestor.parentNode;
      const layers = [layerOf(a.node,ancestor),layerOf(b.node,ancestor)];
      const [first,second] = layers;
      if (layers.some(layer => layer.declared || layer.position === 'sticky' || layer.position !== 'static' && layer.covers)) return;
      if ((first.position === 'fixed') !== (second.position === 'fixed')) return;
      const pairs = [[a,b,second],[b,a,first]];
      for (const [own,other,layer] of pairs) {
        if (own.node.nodeType !== Node.ELEMENT_NODE) continue;
        if ([...own.node.labels ?? []].some(label => label.contains(other.node))) return;
        const box = own.box, inner = other.box;
        // An empty link over a whole card makes all of its words a target.
        if (other.node.nodeType === Node.TEXT_NODE && own.node.matches('a,[role="link"]') && !own.node.innerText.trim() && box.left <= inner.left && box.top <= inner.top && box.right >= inner.right && box.bottom >= inner.bottom) return;
        // A unit or a button may stand in the padding of a field.
        if (own.node.matches(fieldSelector) && layer.position === 'absolute') {
          const style = getComputedStyle(own.node), whole = rect(own.node);
          const content = {left:whole.left + parseFloat(style.paddingLeft),right:whole.right - parseFloat(style.paddingRight),top:whole.top,bottom:whole.bottom};
          if (!isLarge(common(content,inner))) return;
        }
      }
      report(a,b,overlap,[first.branch,second.branch]);
    });
  }
}

export function startObservation({selector, options, reportBinding, expectedChanges = []}) {
  const control = document.querySelector(selector);
  if (!control) throw new Error(`Control not found: ${selector}`);
  const baseline = new Map();
  const findings = [];
  const pending = [];
  const visible = element => element.getClientRects().length && element.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const ignored = element => element.closest('[data-ui-check-ignore]');
  // Pressing a summary shows or hides what is in its details, resizes the elements around it and moves what follows, and nothing else.
  const details = control.matches('summary') ? control.parentElement : undefined;
  const opens = (element,before,bounds) => {
    if (!details || element === control || Math.abs(bounds.x + scrollX - before[0]) > options.tolerance || Math.abs(bounds.width - before[2]) > options.tolerance) return false;
    if (element.contains(details)) return Math.abs(bounds.y + scrollY - before[1]) <= options.tolerance;
    return details.contains(element) || (Math.abs(bounds.height - before[3]) <= options.tolerance && !!(details.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
  };
  const expected = element => expectedChanges.some(selector => element.matches(selector));
  const box = element => { const r = element.getBoundingClientRect(); return [r.x + scrollX,r.y + scrollY,r.width,r.height]; };
  // Scrolling moves a pinned element through the document while it stays put in the window.
  const pinnedBy = new Map([[null,false]]);
  const pinned = element => {
    if (!pinnedBy.has(element)) pinnedBy.set(element,['sticky','fixed'].includes(getComputedStyle(element).position) || pinned(element.parentElement));
    return pinnedBy.get(element);
  };
  const path = element => {
    if (element.id) return {id: element.id};
    const parts = [];
    for (let current = element; current && current !== document.documentElement; current = current.parentElement) parts.unshift(`${current.tagName.toLowerCase()}:nth-child(${[...current.parentElement.children].indexOf(current) + 1})`);
    return {selector: `html>${parts.join('>')}`};
  };
  const controlPath = path(control);
  const interactionSelector = controlPath.id ? `#${CSS.escape(controlPath.id)}` : controlPath.selector;
  const startedAt = performance.now();
  const report = finding => {
    finding.interactionSelector = interactionSelector;
    finding.elapsedMs = performance.now() - startedAt;
    findings.push(finding);
    if (reportBinding) pending.push(window[reportBinding](finding));
  };
  for (const element of document.body.querySelectorAll('*')) {
    if (visible(element) && (element === control || !control.contains(element)) && !ignored(element) && !expected(element)) baseline.set(element, {bounds: box(element), path: path(element), scroll: pinned(element) ? [scrollX,scrollY] : undefined});
  }
  const errorState = element => `${element.textContent}|${element.getAttribute('aria-invalid')}`;
  const initialErrors = new Map([...document.querySelectorAll(options.errorSelector)].filter(element => visible(element) && !ignored(element)).map(element => [element,errorState(element)]));
  let active = true;
  const shifted = new Set();
  const reportedErrors = new Map();
  const sourceURL = location.href;
  const width = document.documentElement.clientWidth;
  let widthChanged = false;
  const watch = () => {
    if (!active) return;
    sample();
    requestAnimationFrame(watch);
  };
  const sample = () => {
    if (location.href !== sourceURL) { active = false; return; }
    const currentWidth = document.documentElement.clientWidth;
    if (!widthChanged && Math.abs(currentWidth - width) > options.tolerance) {
      report({check:'shift', selector:'html', message:`Page width changed from ${width}px to ${currentWidth}px`});
      widthChanged = true;
    }
    for (const [element, before] of baseline) {
      if (shifted.has(element)) continue;
      const current = element.isConnected ? element : before.path.id ? document.getElementById(before.path.id) : document.querySelector(before.path.selector);
      const bounds = current?.getBoundingClientRect();
      const stays = before.scroll && bounds && Math.abs(bounds.x + before.scroll[0] - before.bounds[0]) <= options.tolerance && Math.abs(bounds.y + before.scroll[1] - before.bounds[1]) <= options.tolerance;
      const moved = bounds && (!stays && (Math.abs(bounds.x + scrollX - before.bounds[0]) > options.tolerance || Math.abs(bounds.y + scrollY - before.bounds[1]) > options.tolerance) || Math.abs(bounds.width - before.bounds[2]) > options.tolerance || Math.abs(bounds.height - before.bounds[3]) > options.tolerance);
      if (current && !moved && visible(current)) continue;
      if (current && (ignored(current) || expected(current))) continue;
      if (moved && visible(current) && opens(current,before.bounds,bounds)) continue;
      if (current !== control && details?.contains(current) && !visible(current)) continue;
      const size = values => `${Math.round(values[2])}x${Math.round(values[3])}px`;
      const now = current && visible(current) ? box(current) : undefined;
      const change = now ? `moved ${Math.round(now[0]-before.bounds[0])}px across and ${Math.round(now[1]-before.bounds[1])}px down, ${size(before.bounds)} to ${size(now)}` : 'no longer visible';
      report({check:'shift', selector: element.id ? `#${element.id}` : element.tagName.toLowerCase(), message:`Layout changes while interacting with ${interactionSelector}: ${change}`}); shifted.add(element);
    }
    const sourceControl = control.isConnected ? control : control.id ? document.getElementById(control.id) : document.querySelector(selector);
    const source = (sourceControl ?? control).getBoundingClientRect();
    for (const error of document.querySelectorAll(options.errorSelector)) {
      const state = errorState(error);
      if (!visible(error) || ignored(error) || initialErrors.get(error) === state || reportedErrors.get(error) === state) continue;
      const target = error.getBoundingClientRect();
      const inView = target.top >= 0 && target.bottom <= innerHeight && target.left >= 0 && target.right <= innerWidth;
      const distance = Math.hypot(Math.max(0, source.left-target.right,target.left-source.right), Math.max(0,source.top-target.bottom,target.top-source.bottom));
      if (!inView && distance > options.errorDistance) {
        report({check:'error',selector, message:`Error appears ${distance.toFixed(1)}px from its control outside the viewport`}); reportedErrors.set(error, state);
      }
    }
  };
  requestAnimationFrame(watch);
  window.__uiCheckObservation = {async stop() { active = false; sample(); await Promise.all(pending); return findings; }};
}
