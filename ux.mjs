import {defaults} from './audit.mjs';

export async function auditUx(page, {touch = false, tolerance = defaults.tolerance, componentSelector = defaults.componentSelector, uxTargetMinimum = defaults.uxTargetMinimum, pairGapSpaces = defaults.pairGapSpaces, reference} = {}) {
  if (!Number.isFinite(uxTargetMinimum) || uxTargetMinimum < 0) throw new Error('uxTargetMinimum must be a nonnegative finite number');
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('tolerance must be a nonnegative finite number');
  if (!Number.isFinite(pairGapSpaces) || pairGapSpaces < 0) throw new Error('pairGapSpaces must be a nonnegative finite number');
  const result = await page.evaluate(inspectUx, {touch,tolerance,componentSelector,reference,minimumTarget:uxTargetMinimum,pairGapSpaces,hiddenSize:defaults.visuallyHiddenSize});
  const unnamed = await page.getByRole('img',{name:'',exact:true}).evaluateAll(images => images
    .filter(image => !image.closest('[data-ui-check-ignore]'))
    .map(image => image.id ? `#${image.id}` : image.localName));
  for (const selector of unnamed) result.findings.push({check:'graphic',selector,message:'Graphic has no accessible name'});
  return result;
}

function inspectUx({touch,tolerance,componentSelector,reference,minimumTarget,pairGapSpaces,hiddenSize}) {
  const findings = [], excluded = [], roles = new Map(), categories = new Map(), legends = new Map(), geometry = new Map();
  const label = el => el.id ? `#${CSS.escape(el.id)}` : el.localName + [...el.classList].map(name => `.${CSS.escape(name)}`).join('');
  const excerptLength = 60;
  const add = (check,el,message) => {
    const excerpt = (el.innerText ?? '').trim().replace(/\s+/g,' ').slice(0,excerptLength);
    findings.push({check,selector:label(el),message,...(excerpt && {text:excerpt})});
  };
  const visible = el => !el.closest('[data-ui-check-ignore]') && el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.getClientRects().length;
  const rect = el => el.getBoundingClientRect();
  const differs = (a,b) => Math.abs(a-b) > tolerance;
  const children = el => [...el.children].filter(visible);
  const text = el => el.innerText.trim().replace(/\s+/g,' ');
  const textBox = (node,edge) => {
    const range = document.createRange();
    range.setStart(node,node.data.length-node.data.trimStart().length);
    range.setEnd(node,node.data.trimEnd().length);
    const fragments = [...range.getClientRects()], edgeBox = fragments.at(edge);
    if (!edgeBox) return;
    const line = fragments.filter(box => box.top < edgeBox.bottom && edgeBox.top < box.bottom);
    let left = Math.min(...line.map(box => box.left)), right = Math.max(...line.map(box => box.right));
    for (let owner = node.parentElement; owner; owner = owner.parentElement) {
      const style = getComputedStyle(owner);
      if (style.overflowX === 'visible' || ['inline','contents'].includes(style.display)) continue;
      const box = rect(owner), scale = box.width/owner.offsetWidth;
      const inner = box.left+owner.clientLeft*scale;
      left = Math.max(left,inner);
      right = Math.min(right,inner+owner.clientWidth*scale);
    }
    return {left,right,top:edgeBox.top,bottom:edgeBox.bottom};
  };
  const pair = el => {
    const value = el.lastElementChild, nodes = [];
    const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.data.trim() && visible(walker.currentNode.parentElement)) nodes.push(walker.currentNode);
    const name = nodes.filter(node => !value?.contains(node)).at(-1), first = nodes.find(node => value?.contains(node));
    if (!name || !first) return add('pair-gap',el,'Pair needs label text followed by a value element');
    const a = textBox(name,-1), b = textBox(first,0);
    if (!a || !b || a.bottom <= b.top || b.bottom <= a.top) return;
    const css = getComputedStyle(name.parentElement), context = document.createElement('canvas').getContext('2d');
    context.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const space = context.measureText(' ').width+(parseFloat(css.letterSpacing) || 0)+(parseFloat(css.wordSpacing) || 0);
    const gap = Math.max(b.left-a.right,a.left-b.right);
    if (gap+tolerance < space*pairGapSpaces) add('pair-gap',el,`Label and value are ${gap}px apart, below ${pairGapSpaces} word spaces of ${space}px`);
  };
  const previousValue = (group,key) => reference && Object.hasOwn(reference[group],key) ? reference[group][key] : undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const maxDurationMs = 300, msPerSecond = 1000;
  const minTextContrast = 4.5, minGraphicContrast = 3;
  const layout = /^(?:all|(?:min-|max-)?(?:width|height|block-size|inline-size)|(?:padding|margin|inset|grid|flex|border-width)(?:-|$).*|top|left|bottom|right|gap|row-gap|column-gap|font-size|line-height)$/;
  const motion = /^(?:transform|translate|rotate|scale)$/;
  const colors = new Map();
  const dropdowns = new Map();
  const pixel = new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});
  // https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html#dfn-relative-luminance
  function rgba(color) {
    if (!colors.has(color)) {
      pixel.clearRect(0,0,1,1);
      pixel.fillStyle = color;
      pixel.fillRect(0,0,1,1);
      const maxChannel = 255;
      colors.set(color,Array.from(pixel.getImageData(0,0,1,1).data,channel => channel/maxChannel));
    }
    return colors.get(color);
  }
  function luminance([r,g,b]) {
    const linear = channel => channel <= 0.04045 ? channel/12.92 : ((channel+0.055)/1.055)**2.4;
    return 0.2126*linear(r)+0.7152*linear(g)+0.0722*linear(b);
  }
  function blend(top,base) {
    const alpha = top[3];
    return alpha === 1 ? top : [0,1,2].map(i => top[i]*alpha+base[i]*(1-alpha));
  }
  // A picture laid under the text is its background, and only its pixels tell the contrast.
  function besidePicture(node,box) {
    for (const other of node.parentElement?.children ?? []) {
      if (other === node || !['absolute','fixed'].includes(getComputedStyle(other).position)) continue;
      for (const media of [other,...other.querySelectorAll('img,video,canvas')]) {
        if (!media.matches('img,video,canvas') || !media.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
        const b = rect(media);
        if (b.width && b.height && b.top < box.bottom && b.bottom > box.top && b.left < box.right && b.right > box.left) return true;
      }
    }
    return false;
  }
  function contrast(el,color,minimum) {
    const box = rect(el), layers = [];
    let base;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.opacity !== '1' || style.mixBlendMode !== 'normal' || style.filter !== 'none') return false;
      if (base) continue;
      if (style.backgroundImage !== 'none') return false;
      const layer = rgba(style.backgroundColor);
      if (layer[3] === 1) base = layer;
      else if (layer[3]) layers.push(layer);
      if (!base && besidePicture(node,box)) return false;
    }
    if (!base && getComputedStyle(document.documentElement).colorScheme !== 'normal') return false;
    base ??= rgba('white');
    while (layers.length) base = blend(layers.pop(),base);
    const foreground = luminance(blend(rgba(color),base)), background = luminance(base);
    const ratio = (Math.max(foreground,background)+0.05)/(Math.min(foreground,background)+0.05);
    if (ratio < minimum) add('contrast',el,`Contrast ${ratio.toFixed(2)}:1 is below ${minimum}:1`);
    return true;
  }
  function transitions(el,style) {
    const durations = style.transitionDuration.split(',').map(value => parseFloat(value)*msPerSecond);
    for (const [index,property] of style.transitionProperty.split(', ').entries()) {
      const ms = durations[index % durations.length];
      if (!ms || property === 'none') continue;
      if (ms >= maxDurationMs) add('duration',el,`${property} takes ${ms}ms, expected less than ${maxDurationMs}ms`);
      if (layout.test(property)) add('layout-transition',el,`Transition includes ${property}`);
      const phase = el.dataset.uiMotion;
      if (phase) {
        const easing = style.transitionTimingFunction.split(/,\s*(?![^()]*\))/);
        const expected = {enter:'ease-out',leave:'ease-out',move:'ease-in-out'}[phase];
        if (expected && easing[index % easing.length] !== expected) add('easing',el,`${phase} should use ${expected}`);
        const minFeedbackMs = 100, maxFeedbackMs = 160;
        if (['press','hover'].includes(phase) && (ms < minFeedbackMs || ms > maxFeedbackMs)) add('feedback-duration',el,`${phase} takes ${ms}ms, expected ${minFeedbackMs} to ${maxFeedbackMs}ms`);
      }
      if (reduced && (layout.test(property) || motion.test(property))) add('reduced-motion',el,`${property} still transitions with reduced motion`);
    }
  }
  function words(el) {
    const navigation = el.closest('nav,dialog,[role="navigation"],[role="menu"],.drawer-title,.site-brand');
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      for (const word of node.data.matchAll(/[\p{Script=Latin}\p{N}]+/gu)) {
        const segments = word[0].split(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u);
        const besideBreak = (word.index === 0 && node.previousSibling?.localName === 'wbr') ||
          (word.index+word[0].length === node.length && node.nextSibling?.localName === 'wbr');
        if (!navigation && !besideBreak && segments.length === 1) continue;
        let start = word.index;
        const range = document.createRange();
        for (const segment of segments) {
          range.setStart(node,start);
          start += segment.length;
          range.setEnd(node,start);
          const lines = range.getClientRects();
          if (lines.length > 1 && differs(lines[0].top,lines[lines.length-1].top)) {
            add('mid-word',el,`"${word[0]}" breaks inside "${segment}"`);
          }
        }
      }
    }
  }
  function tokenWrap(el,style) {
    const url = el.matches('a');
    const command = el.matches('pre');
    let container = el;
    while (url && (style.display === 'inline' || style.display === 'contents')) {
      container = container.parentElement;
      style = getComputedStyle(container);
    }
    const width = container.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let token = '', previous, split, length = 0, first, last;
    function finish() {
      const fits = length <= width+tolerance;
      if (split && (url ? fits : split.illegal || (command && fits))) {
        if (url) {
          add('url-wrap',el,`"${el.textContent}" breaks inside "${token}" at ${split.index}`);
          return true;
        }
        add('code-wrap',el,`"${token}" wraps at ${split.index} (${length}px in ${width}px)`);
      }
      token = '';
      previous = split = undefined;
      length = 0;
    }
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!url && !command && !node.parentElement.closest('code')) {
        finish();
        continue;
      }
      for (let i = 0; i < node.length; i++) {
        const char = node.data[i];
        if (/\s/.test(char)) {
          finish();
          continue;
        }
        range.setStart(node,i);
        range.setEnd(node,i+1);
        const current = range.getBoundingClientRect();
        if (!current.width) continue;
        if (url) {
          first ??= current;
          last = current;
          if ((/[/?&#=]$/.test(token) || /[.-]/.test(char)) && finish()) return;
        }
        if (previous && current.top >= previous.bottom) {
          const illegal = !token.endsWith('/') && !/\p{Lu}/u.test(char);
          if (!split || illegal) split = {index:token.length,illegal};
        }
        length += current.width;
        token += char;
        previous = current;
      }
    }
    if (finish() || !url || !first) return;
    const before = el.previousSibling, after = el.nextSibling;
    const opening = before?.nodeType === Node.TEXT_NODE && before.data.match(/[\p{Ps}\p{Pi}"']+$/u);
    const closing = after?.nodeType === Node.TEXT_NODE && after.data.match(/^[\p{Pe}\p{Pf}"'.,;:!?]+/u);
    if (opening) {
      range.setStart(before,opening.index);
      range.setEnd(before,opening.index+1);
      if (range.getBoundingClientRect().bottom <= first.top) add('url-wrap',el,`"${opening[0]}" separated from the start of "${el.textContent}"`);
    }
    if (closing) {
      range.setStart(after,closing[0].length-1);
      range.setEnd(after,closing[0].length);
      if (range.getBoundingClientRect().top >= last.bottom) add('url-wrap',el,`"${closing[0]}" separated from the end of "${el.textContent}"`);
    }
  }
  function listWrap(el,box,style) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = [...range.getClientRects()].filter(line => line.width);
    const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    let first;
    while (!first && walker.nextNode()) {
      const node = walker.currentNode;
      const start = node.data.search(/\S/);
      if (start < 0) continue;
      range.setStart(node,start);
      range.setEnd(node,start+1);
      first = range.getClientRects()[0];
    }
    if (!first) return;
    const top = box.top+parseFloat(style.borderTopWidth)+parseFloat(style.paddingTop);
    const advance = style.lineHeight === 'normal' ? first.height : parseFloat(style.lineHeight);
    if (first.top+first.height/2-top >= advance) {
      add('list-wrap',el,`Marker alone before "${text(el)}"`);
    }
    if (el.querySelector(':scope > :not(br)')) return;
    const wrapped = lines.filter(line => line.top >= first.bottom);
    if (!wrapped.length) return;
    const offset = wrapped.find(line => differs(line.left,first.left));
    if (offset) add('list-wrap',el,`"${text(el)}" continues at ${offset.left}px instead of ${first.left}px`);
    pixel.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const available = box.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth)-first.left;
    if (pixel.measureText(text(el)).width <= available) add('list-wrap',el,`"${text(el)}" fits on one line`);
  }
  function fieldRows(el) {
    let peer;
    for (const item of children(el)) {
      const input = item.querySelector(item.matches('label')
        ? ':scope > :is(input,select)'
        : ':scope > label > :is(input,select), :scope > fieldset > label > input');
      if (!input || !visible(input)) continue;
      const box = rect(item), top = rect(input).top;
      if (!peer || box.top >= peer.box.bottom || box.bottom <= peer.box.top) peer = {box,top};
      else if (differs(top,peer.top)) add('field-row',input,`Control starts at ${top}px instead of ${peer.top}px`);
    }
  }
  function contentBoxes(el,omit) {
    const boxes = [];
    for (const child of el.childNodes) {
      if (child === omit) continue;
      if (child.nodeType === Node.TEXT_NODE && child.data.trim()) {
        const range = document.createRange();
        range.selectNodeContents(child);
        boxes.push(range.getBoundingClientRect());
      } else if (child instanceof Element && visible(child) && !['fixed','absolute'].includes(getComputedStyle(child).position)) {
        boxes.push(rect(child));
      }
    }
    return boxes.filter(b => b.width && b.height);
  }
  const cardComponent = '.card,[class$="-card"],[class*="-card "],[data-ui-component="card"]';
  const cardSelector = `${cardComponent},[data-ui-center]`;
  const contentCard = `:is(${cardComponent}):not(.control-card,.stat-card)`;
  const gridCards = new Set(), peers = new Set();
  function cardGrid(el,style) {
    // A card that has not faded in yet still shapes its row.
    const laidOut = [...el.children].filter(item => item.getClientRects().length && item.matches(cardSelector) && !['absolute','fixed'].includes(getComputedStyle(item).position));
    const items = laidOut.filter(visible);
    if (!items.length) return;
    const {rowGap,columnGap} = style;
    if (rowGap !== columnGap) add('card-gap',el,`Row gap ${rowGap}, column gap ${columnGap}`);
    const cards = items.map(item => ({item,box:rect(item),content:item.matches(contentCard)})).sort((a,b) => a.box.top-b.box.top);
    let tallest = 0;
    for (const card of cards) {
      if (card.content) tallest = Math.max(tallest,card.box.height);
    }
    let first;
    for (const card of cards) {
      const {item,box} = card;
      gridCards.add(item);
      if (laidOut.length > 1) peers.add(item);
      if (card.content && differs(box.height,tallest)) add('card-height',item,`Height ${box.height}px vs tallest card ${tallest}px`);
      if (!first || box.top >= first.box.bottom) {
        first = card;
        continue;
      }
      if (differs(box.top,first.box.top)) add('card-row',item,`Top ${box.top}px vs ${first.box.top}px`);
      const padding = getComputedStyle(item).padding;
      if (padding !== getComputedStyle(first.item).padding) add('card-insets',item,`Padding ${padding} differs from ${label(first.item)}`);
    }
  }
  function frame(el,style,box) {
    const pseudo = getComputedStyle(el,'::before');
    const centered = pseudo.content !== 'none' && pseudo.position === 'absolute' && pseudo.translate === '-50% -50%' && parseFloat(pseudo.borderTopWidth);
    if (!centered && !parseFloat(style.borderTopWidth) && !el.hasAttribute('data-ui-insets')) return;
    const legend = el.matches('fieldset') ? el.querySelector(':scope > legend') : null;
    const boxes = contentBoxes(el,legend);
    if (!boxes.length) return;
    const border = centered ? pseudo : style;
    const top = legend && visible(legend) ? rect(legend).bottom : box.top+parseFloat(style.borderTopWidth);
    const offset = (span,size,side) => {
      const line = parseFloat(border[side]);
      if (!centered) return line;
      return (span-parseFloat(border[size]))/2 + (border.boxSizing === 'border-box' ? line : 0);
    };
    const gaps = [
      Math.min(...boxes.map(b => b.top))-(centered ? box.top+offset(box.height,'height','borderTopWidth') : top),
      box.right-Math.max(...boxes.map(b => b.right))-offset(box.width,'width','borderRightWidth'),
      box.bottom-Math.max(...boxes.map(b => b.bottom))-offset(box.height,'height','borderBottomWidth'),
      Math.min(...boxes.map(b => b.left))-box.left-offset(box.width,'width','borderLeftWidth'),
    ];
    if (peers.has(el)) gaps[2] = Math.min(gaps[2],parseFloat(style.paddingBottom));
    if (differs(Math.max(...gaps),Math.min(...gaps))) add('visible-insets',el,`Top/right/bottom/left gaps: ${gaps.map(n => n.toFixed(2)).join('/')}px`);
  }
  function card(el,style,box) {
    const boxes = contentBoxes(el);
    if (!boxes.length) return;
    const top = Math.min(...boxes.map(b => b.top)), bottom = Math.max(...boxes.map(b => b.bottom));
    if (peers.has(el)) {
      const offset = top-box.top-parseFloat(style.borderTopWidth)-parseFloat(style.paddingTop);
      if (differs(offset,0)) add('card-top',el,`Content starts ${offset}px from the top padding`);
      return;
    }
    if (el.matches('.card,.player-copy,[data-ui-center]')) {
      const dx = boxes.map(b => (b.left+b.right-box.left-box.right)/2);
      const dy = (top+bottom-box.top-box.bottom)/2;
      if (dx.some(x => differs(x,0)) || differs(dy,0)) add('card-center',el,`Child centre offsets ${dx.join(', ')}px, group vertical offset ${dy}px`);
    }
    const slack = box.height-(bottom-top)-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
      -parseFloat(style.borderTopWidth)-parseFloat(style.borderBottomWidth);
    if (slack > tolerance) add('card-height',el,`Card has ${slack}px of extra height`);
  }
  // WCAG 2.2 success criteria 2.5.5 and 2.5.8 exempt a target in a sentence: the line height sets its size.
  function inSentence(el,style) {
    if (!el.matches('a[href]') || style.display !== 'inline') return false;
    const flow = element => {
      let block = element;
      while (getComputedStyle(block).display === 'inline') block = block.parentElement;
      return block;
    };
    const block = flow(el.parentElement);
    const walker = document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const {data,parentElement:owner} = walker.currentNode;
      if (/[\p{L}\p{N}]/u.test(data) && !owner.closest('a,button') && flow(owner) === block && visible(owner)) return true;
    }
    return false;
  }
  function blank(el,style,box) {
    if (box.height <= tolerance || box.width <= tolerance || ['absolute','fixed'].includes(style.position) || el.closest('[aria-hidden="true"]')) return;
    const covers = other => { const b = rect(other); return other !== el && b.height && b.top < box.bottom && b.bottom > box.top && b.left < box.right && b.right > box.left; };
    if ([...el.parentElement.children].some(covers)) return;
    const drawn = ['','::before','::after'].some(part => {
      const own = part ? getComputedStyle(el,part) : style;
      return (part && own.content !== 'none') || own.backgroundImage !== 'none' || rgba(own.backgroundColor)[3] || own.boxShadow !== 'none' || ['Top','Right','Bottom','Left'].some(side => parseFloat(own[`border${side}Width`]));
    });
    if (!drawn) add('blank-space',el,`Empty element takes ${box.height}px of height`);
  }
  function target(el,box) {
    const input = el.querySelector('input:is([type="checkbox"],[type="radio"])');
    const boxes = contentBoxes(el);
    if (!boxes.length) return;
    const dy = (Math.min(...boxes.map(b => b.top))+Math.max(...boxes.map(b => b.bottom))-box.top-box.bottom)/2;
    if (differs(dy,0)) add('control-center',el,`Target content vertical offset ${dy}px`);
    const row = el.matches('summary') ? el.parentElement : el;
    const above = row.previousElementSibling;
    const style = getComputedStyle(el);
    const inset = parseFloat(style.paddingLeft);
    const prior = above && visible(above) && rect(above).bottom <= box.top;
    const peer = prior && above.matches('details') ? above.querySelector('summary') : null;
    const edge = peer ? rect(peer).left+parseFloat(getComputedStyle(peer).paddingLeft)
      : prior ? rect(above).left : box.left+(input ? 0 : inset);
    const marker = input ?? el.querySelector(':scope > :is(svg,[data-ui-marker]):first-child');
    const left = marker ? rect(marker).left : box.left+inset+parseFloat(style.textIndent);
    if (differs(left,edge)) add('control-edge',input ?? el,`Control starts ${left-edge}px from column edge`);
    if (!el.matches(':focus-within')) return;
    for (const name of ['::before','::after']) {
      const outline = getComputedStyle(el,name);
      if (outline.content === 'none' || !parseFloat(outline.outlineWidth) || outline.position !== 'absolute') continue;
      const x = (parseFloat(outline.left)-parseFloat(outline.right))/2;
      const y = (parseFloat(outline.top)-parseFloat(outline.bottom))/2;
      if (differs(x,0) || differs(y,0)) add('focus-center',el,`${name} outline centre offset ${x}px, ${y}px`);
    }
  }
  function axisSpacing(el,style,property) {
    const left = style[`${property}Left`], top = style[`${property}Top`];
    if (left === top || left !== style[`${property}Right`] || top !== style[`${property}Bottom`]) return;
    if (property === 'margin' && ['left','top','right','bottom'].some(side => el.computedStyleMap().get(`margin-${side}`).toString() === 'auto')) return;
    if (differs(parseFloat(left),parseFloat(top))) {
      const name = property === 'padding' ? 'Padding' : 'Margin';
      add('axis-spacing',el,`${name}: ${left} horizontal, ${top} vertical`);
    }
  }
  function component(el,style,box) {
    const role = el.dataset.uiComponent || `${el.localName}.${el.className}`;
    const values = {fontSize:style.fontSize,padding:style.padding,radius:style.borderRadius};
    const baseline = roles.get(role) ?? (reference?.width === innerWidth && previousValue('roles',role));
    if (baseline) {
      for (const key of Object.keys(values)) if (values[key] !== baseline[key]) add('role-style',el,`${role} ${key} is ${values[key]}, expected ${baseline[key]}`);
    }
    if (!roles.has(role)) roles.set(role,values);
    const content = children(el).filter(child => !['fixed','absolute'].includes(getComputedStyle(child).position));
    if (differs(parseFloat(style.paddingLeft),parseFloat(style.paddingRight))) add('insets',el,`Horizontal padding is ${style.paddingLeft} and ${style.paddingRight}`);
    if (content.length) {
      const boxes = content.map(rect);
      if (content[0].matches('h1,h2,h3,h4,h5,h6,[role="heading"]') && boxes.length > 1) {
        const above = boxes[0].top-box.top, below = boxes[1].top-boxes[0].bottom;
        if (below >= 0 && differs(above,below)) add('title-gap',content[0],`Title gaps are ${above}px and ${below}px`);
      }
    }
    if (el.parentElement.matches(componentSelector)) {
      const parent = getComputedStyle(el.parentElement);
      const framed = s => parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none';
      if (framed(style) && framed(parent)) add('nested-frame',el,'Nested components both have borders or shadows');
    }
  }
  function row(el) {
    const items = children(el);
    let previous, gap;
    for (const item of items) {
      const box = rect(item);
      if (previous && box.top < previous.bottom && box.bottom > previous.top) {
        if (differs(box.height,previous.height) || differs(box.top+box.height/2,previous.top+previous.height/2)) add('row',item,`Height/centre ${box.height}/${box.top+box.height/2}px vs ${previous.height}/${previous.top+previous.height/2}px`);
        const distance = Math.max(box.left-previous.right,previous.left-box.right);
        if (gap !== undefined && differs(gap,distance)) add('gap',item,`Row gap ${distance}px vs ${gap}px`);
        gap = distance;
      } else gap = undefined;
      previous = box;
    }
  }
  function grid(el) {
    const boxes = children(el).map(rect);
    if (!boxes.length) return;
    const rows = [];
    for (const box of boxes) {
      const last = rows.at(-1);
      if (!last || differs(last[0].top,box.top)) rows.push([box]);
      else last.push(box);
    }
    const columns = rows[0].length;
    if (rows.some((line,index) => line.length > columns || (index < rows.length-1 && line.length < columns))) add('wrap',el,`Items per row: ${rows.map(line => line.length).join(', ')}`);
    if (el.dataset.uiGrid) {
      const ratios = el.dataset.uiGrid.split(':').map(Number);
      if (ratios.some(value => !Number.isFinite(value) || value <= 0)) throw new Error(`Invalid width ratio on ${label(el)}`);
      if (columns > 1 && (columns !== ratios.length || rows.some(line => line.length === columns && line.some((box,i) => differs(box.width,line[0].width*ratios[i]/ratios[0]))))) add('ratio',el,`Expected ${el.dataset.uiGrid}, measured ${rows[0].map(box => box.width).join(':')}`);
    }
  }
  function navbar(header,nav) {
    const links = children(nav).filter(item => item.matches('a'));
    if (links.length < 2) return;
    const bar = rect(header), style = getComputedStyle(header);
    const top = bar.top+parseFloat(style.borderTopWidth);
    const bottom = bar.bottom-parseFloat(style.borderBottomWidth);
    let previous;
    for (const link of links) {
      const box = rect(link);
      const above = box.top-top, below = bottom-box.bottom;
      if (differs(above,below)) add('navbar-gap',link,`Clearance above ${above}px, below ${below}px`);
      if (previous && box.top < previous.bottom && box.bottom > previous.top) {
        const gap = Math.max(box.left-previous.right,previous.left-box.right);
        if (differs(gap,2*above)) add('navbar-gap',link,`Link gap ${gap}px vs twice the top clearance ${above}px`);
      }
      previous = box;
    }
  }
  function siteTitle(container,selector) {
    const title = container.querySelector(selector);
    if (title && visible(title)) {
      const nodes = document.createTreeWalker(title,NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (nodes.nextNode()) {
        const node = nodes.currentNode;
        if (!node.data.trim() || !visible(node.parentElement) || !rgba(getComputedStyle(node.parentElement).color)[3]) continue;
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.width && box.height) return;
      }
    }
    add('site-title',title ?? container,'Site title is missing or invisible');
  }
  for (const header of document.querySelectorAll('header.site-header:not([data-ui-check-ignore])')) {
    if (!header.hasAttribute('data-site-header') || header.matches('.is-collapsed,[data-has-brand]')) {
      siteTitle(header,'.site-brand,.brand');
    }
    for (const nav of header.querySelectorAll('.nav-links,.site-nav')) {
      if (visible(nav) && !nav.closest('dialog')) navbar(header,nav);
    }
    for (const drawer of header.querySelectorAll('dialog.site-drawer[open]')) siteTitle(drawer,'.drawer-title');
  }
  if (!document.documentElement.lang.trim()) add('language',document.documentElement,'Missing page language');
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el)) continue;
    const style = getComputedStyle(el), box = rect(el);
    if (el.matches('[role="menu"],[role="tooltip"],[role="listbox"]:not(select),:popover-open') && (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)) add('popup',el,`Popup bounds ${box.left},${box.top} to ${box.right},${box.bottom} exceed ${innerWidth}x${innerHeight}`);
    const isComponent = el.matches(componentSelector);
    if (isComponent) component(el,style,box);
    if (isComponent || el.matches('[data-ui-insets],.card,.panel,[class$="-card"],[class*="-card "],[class$="-panel"],[class*="-panel "],[role="group"],[role="toolbar"],.button-group,.field-group')) frame(el,style,box);
    if (gridCards.has(el) || el.matches('.card,.player-copy,[data-ui-center]')) card(el,style,box);
    if (!el.childElementCount && !el.textContent.trim() && el.matches('p,div,span,small,output')) blank(el,style,box);
    if (el.matches('summary,label:has(input:is([type="checkbox"],[type="radio"]))')) target(el,box);
    if (!isComponent && !el.hasAttribute('data-ui-spacing') && el.matches('button[class],[role="button"][class],a[class*="button"]')) axisSpacing(el,style,'padding');
    if (isComponent || el.hasAttribute('data-ui-spacing')) {
      axisSpacing(el,style,'padding');
      axisSpacing(el,style,'margin');
    }
    if (el.matches('[data-ui-grid]')) grid(el);
    if (style.display === 'grid' || style.display === 'inline-grid') {
      cardGrid(el,style);
      fieldRows(el);
    }
    if (el.matches('pre,li:has(code)') || (el.matches('a[href]') && /^https?:\/\/\S+$/i.test(el.textContent.trim()))) tokenWrap(el,style);
    if (el.matches('li') && style.display === 'list-item' && (style.listStyleType !== 'none' || getComputedStyle(el,'::before').content !== 'none')) listWrap(el,box,style);
    if (el.dataset.uiMeasure) {
      const key = el.dataset.uiMeasure;
      if (geometry.has(key)) throw new Error(`Duplicate data-ui-measure: ${key}`);
      const values = {left:box.left,right:box.right,width:box.width,height:box.height,fontSize:parseFloat(style.fontSize),paddingLeft:parseFloat(style.paddingLeft),paddingRight:parseFloat(style.paddingRight)};
      geometry.set(key,values);
      const previous = previousValue('geometry',key);
      if (previous && Math.abs(reference.width-innerWidth) === 1) {
        for (const name of ['fontSize','paddingLeft','paddingRight']) if (differs(values[name],previous[name])) add('jump',el,`${name} changed from ${previous[name]} to ${values[name]}px across adjacent widths`);
      }
      if (!box.width || !box.height) add('vanished',el,`Measured ${box.width}x${box.height}px`);
    }
    if (el.matches('[role="toolbar"],[role="tablist"],[data-ui-row]')) row(el);
    if (el.matches('[data-ui-pair]')) pair(el);
    if (el.matches('[data-ui-column]')) {
      const boxes = children(el).map(rect);
      for (const b of boxes.slice(1)) if (differs(b.left,boxes[0].left) || differs(b.right,boxes[0].right)) add('edges',el,`Edge offsets ${b.left-boxes[0].left}px and ${b.right-boxes[0].right}px`);
    }
    if (el.matches('button,[role="button"]') && !el.children.length && el.textContent.trim()) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const content = range.getBoundingClientRect();
      const dx = content.left+content.width/2-box.left-box.width/2, dy = content.top+content.height/2-box.top-box.height/2;
      if (content.width && (differs(dx,0) || differs(dy,0))) add('centering',el,`Label centre offset ${dx}px, ${dy}px`);
    }
    if (touch && el.matches('a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="tab"],[role="option"],[role="menuitem"],[tabindex]:not([tabindex^="-"])') && !el.matches(':disabled,[aria-disabled="true"]') && !inSentence(el,style)) {
      const boxes = [box,...Array.from(el.labels ?? []).filter(visible).map(rect)];
      if (boxes.every(b => b.width < minimumTarget || b.height < minimumTarget)) add('target',el,`Target ${box.width}x${box.height}px is below ${minimumTarget}x${minimumTarget}px`);
    }
    if (style.transitionDuration !== '0s') transitions(el,style);
    if (reduced && style.animationName !== 'none' && el.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => Object.keys(frame).some(key => motion.test(key) || layout.test(key))))) add('reduced-motion',el,'Animation still moves with reduced motion');
    if (el.matches('select,[role="combobox"],[role="option"],[role="listbox"]') && el.clientWidth && el.scrollWidth > el.clientWidth+tolerance) add('dropdown',el,`Value needs ${el.scrollWidth}px in ${el.clientWidth}px`);
    if (el.matches('select,[role="combobox"],[role="listbox"],[role="option"]')) {
      const role = el.getAttribute('role') ?? el.localName;
      const format = {align:style.textAlign,border:parseFloat(style.borderTopWidth) ? style.borderTopColor : 'none'};
      const peer = dropdowns.get(role);
      if (peer && (format.align !== peer.align || format.border !== peer.border)) add('dropdown-style',el,`${role} alignment or border differs from its peers`);
      if (!peer) dropdowns.set(role,format);
    }
    if (el.matches('select')) {
      for (const name of el.labels) {
        if (!visible(name)) continue;
        const walker = document.createTreeWalker(name,NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent.trim() || node.parentElement.closest('select') || !visible(node.parentElement)) continue;
          const own = rect(node.parentElement);
          if (own.width <= hiddenSize && own.height <= hiddenSize) continue;
          range.selectNodeContents(node);
          const bounds = range.getBoundingClientRect();
          if (bounds.width > hiddenSize && bounds.height > hiddenSize && bounds.bottom > box.top && bounds.top < box.bottom) {
            add('select-label',el,'Label and select value share a row');
            break;
          }
        }
      }
      pixel.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      pixel.letterSpacing = style.letterSpacing;
      const width = Math.max(0,...Array.from(el.options,option => pixel.measureText(option.label).width));
      pixel.letterSpacing = '0px';
      const available = el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      if (width > available+tolerance) add('dropdown',el,`Longest option needs ${width.toFixed(1)}px in ${available}px`);
    }
    if (el.matches('[data-ui-empty]') && !text(el)) add('empty',el,'Empty result has no explanation');
    if (el.matches('[data-ui-legend]') && (el.scrollWidth > el.clientWidth+tolerance || el.scrollHeight > el.clientHeight+tolerance)) add('legend-clip',el,'Legend exceeds its container');
    if (el.matches('[data-ui-content]')) {
      const left = box.left, right = document.documentElement.clientWidth-box.right;
      if (differs(left,right)) add('content-center',el,`Content margins are ${left}px and ${right}px`);
      const cap = Number(el.dataset.uiContent);
      if (el.dataset.uiContent && (!Number.isFinite(cap) || cap <= 0)) throw new Error(`Invalid content width on ${label(el)}`);
      if (cap && box.width > cap+tolerance) add('content-width',el,`Width ${box.width}px exceeds ${cap}px`);
    }
    if (el.matches('table,[role="table"]')) {
      const zeros = [...el.querySelectorAll('td,[role="cell"]')].filter(cell => visible(cell) && cell.closest('table,[role="table"]') === el && text(cell) === '0');
      if (zeros.length > 1) add('zeros',el,`${zeros.length} cells show zero`);
    }
    if (el instanceof HTMLElement) words(el);
    if (el.matches('h1,h2,h3,h4,h5,h6,p,figcaption,caption,small,[role="heading"]')) {
      const value = text(el), previous = el.previousElementSibling;
      const joined = value.match(/[\p{Ll}\p{N}][.!?]\p{Lu}\p{Ll}+/u);
      if (joined) add('sentence-space',el,`Missing space after punctuation in "${joined[0]}"`);
      if (value && previous instanceof HTMLElement && visible(previous) && text(previous) === value) add('duplicate',el,'Text repeats the preceding element');
      if (/^(?:preview|work in progress)[.!]?$/i.test(value)) add('meta',el,'Visible draft label');
    }
    if (el.matches('a[role="doc-noteref"],sup a[href^="#"]')) add('footnote',el,'Footnote marker in visible copy');
    if (el.dataset.uiCategory) {
      const category = el.dataset.uiCategory;
      const color = el instanceof SVGElement ? style.fill : style.backgroundColor;
      const expected = categories.get(category) ?? previousValue('categories',category);
      if (expected && expected !== color) add('category',el,`${category} uses ${color} instead of ${expected}`);
      if (!categories.has(category)) categories.set(category,color);
    }
    if (el.dataset.uiLegend) {
      const key = el.dataset.uiLegend;
      const order = [...el.querySelectorAll('[data-ui-category]')].filter(visible).map(item => item.dataset.uiCategory);
      const previous = legends.get(key) ?? previousValue('legends',key);
      if (previous) {
        const common = order.filter(item => previous.includes(item));
        if (common.some((item,i) => i && previous.indexOf(item) < previous.indexOf(common[i-1]))) add('legend-order',el,`Legend order changed to ${order.join(', ')}`);
      }
      legends.set(key,order);
      const plot = el.parentElement.querySelector('[data-ui-plot]');
      if (plot && visible(plot)) {
        const b = rect(plot);
        if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) add('legend-overlap',el,'Legend overlaps plot');
      }
    }
    if (el.matches('[data-ui-bar]')) {
      const value = el.querySelector('[data-ui-value]');
      if (value && visible(value)) {
        const range = document.createRange();
        range.selectNodeContents(value);
        const b = range.getBoundingClientRect();
        if (b.left < box.left-tolerance || b.right > box.right+tolerance) add('bar-label',value,`Label bounds ${b.left} to ${b.right}px exceed bar ${box.left} to ${box.right}px`);
      }
    }
    if (el.matches('tfoot td,tfoot th,[data-ui-total]')) {
      const peer = el.closest('table')?.tBodies[0]?.rows[0]?.cells[el.cellIndex];
      if (peer && visible(peer) && Number(style.fontWeight) <= Number(getComputedStyle(peer).fontWeight) && !parseFloat(style.borderTopWidth)) add('total',el,'Total has neither extra weight nor a top rule');
    }
    if (el.matches('tr [aria-expanded]')) {
      const cell = el.closest('td,th');
      if (cell) {
        const walker = document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent.trim() || el.contains(node) || !visible(node.parentElement)) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const bounds = range.getBoundingClientRect();
          const offset = box.top+box.height/2-bounds.top-bounds.height/2;
          if (differs(offset,0)) add('row-toggle',el,`Toggle centre offset ${offset}px`);
          break;
        }
      }
    }
    if (el.matches('td,th') && style.position === 'sticky' && (style.left !== 'auto' || style.right !== 'auto')) {
      const divider = style.left !== 'auto' ? style.borderRightWidth : style.borderLeftWidth;
      if (!parseFloat(divider) && style.boxShadow === 'none') add('sticky',el,'Sticky column has no divider');
      for (const cell of el.parentElement.cells) {
        if (cell === el || !visible(cell) || !/^[\s\d.,%+\-−$£€]+$/.test(text(cell))) continue;
        const range = document.createRange();
        range.selectNodeContents(cell);
        const b = range.getBoundingClientRect();
        if (b.left < box.right && b.right > box.left) add('sticky-overlap',cell,'Number overlaps the sticky column');
      }
    }
    if (box.width <= hiddenSize || box.height <= hiddenSize || el.closest(':disabled,[aria-disabled="true"]')) continue;
    const graphic = el.matches('svg[role="img"] :is(path,rect,circle,polygon,ellipse)') && style.fill !== 'none' && !style.fill.startsWith('url(');
    const hasText = [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if ((graphic || hasText) && !contrast(el,graphic ? style.fill : style.color,graphic ? minGraphicContrast : minTextContrast)) excluded.push({selector:label(el),reason:'Contrast requires pixel sampling'});
  }
  if (reference) for (const key of Object.keys(reference.geometry)) {
    if (!geometry.has(key)) findings.push({check:'vanished',selector:`[data-ui-measure="${CSS.escape(key)}"]`,message:`No visible box at ${innerWidth}px`});
  }
  return {excluded,findings,width:innerWidth,height:innerHeight,devicePixelRatio,roles:Object.fromEntries(roles),categories:Object.fromEntries(categories),legends:Object.fromEntries(legends),geometry:Object.fromEntries(geometry)};
}

export async function auditPointer(page,selector,{touch = false,settleMs = defaults.observationMs,tolerance = defaults.tolerance} = {}) {
  if (![settleMs,tolerance].every(value => Number.isFinite(value) && value >= 0)) throw new Error('settleMs and tolerance must be nonnegative finite numbers');
  const target = page.locator(selector);
  if (await target.count() !== 1) throw new Error(`Pointer check needs one control: ${selector}`);
  await target.scrollIntoViewIfNeeded();
  const findings = [], samples = [];
  const sample = async state => {
    await page.waitForTimeout(settleMs);
    const data = await target.evaluate(el => {
      const style = getComputedStyle(el);
      const {x,y,width,height} = el.getBoundingClientRect();
      const tooltip = [...document.querySelectorAll('[role="tooltip"]')].find(tip => tip.checkVisibility({opacityProperty:true,visibilityProperty:true}) && !tip.closest('[data-ui-check-ignore]'));
      const appearance = [style.color,style.backgroundColor,style.borderColor,style.boxShadow,style.opacity,style.transform,style.outline,style.textDecoration];
      return {x,y,width,height,appearance,tooltip:tooltip?.getBoundingClientRect().toJSON()};
    });
    samples.push({state,...data});
    return data;
  };
  const add = (check,message) => findings.push({check,selector,message});
  await page.mouse.move(-1,-1);
  const idle = await sample('idle');
  const x = idle.x+idle.width/2, y = idle.y+idle.height/2;
  const overTarget = x => target.evaluate((el,{x,y}) => el.contains(document.elementFromPoint(x,y)),{x,y});
  await page.mouse.move(x,y);
  const hover = await sample('hover');
  const same = (a,b) => a.appearance.every((value,i) => value === b.appearance[i]);
  if (touch && !same(idle,hover)) add('touch-hover','Hover changed appearance in a touch context');
  if (!touch && same(idle,hover) && !hover.tooltip) add('hover','Hover did not change control appearance');
  if (['x','y','width','height'].some(key => Math.abs(idle[key]-hover[key]) > tolerance)) add('hover-shift','Hover moved or resized the hit area');
  if (!await overTarget(x)) {
    add('pointer','Pointer no longer hits the control');
    return {findings,samples};
  }
  if (!touch) {
    await page.mouse.down();
    try {
      const pressed = await sample('pressed');
      if (same(hover,pressed)) add('pressed','Press did not change control appearance');
    } finally { await page.mouse.up(); }
  } else await target.tap();
  await sample('click');
  const nextX = x+idle.width/4;
  await page.mouse.move(nextX,y);
  await sample('move');
  if (!await overTarget(nextX)) {
    add('pointer','Pointer no longer hits the control after click');
    return {findings,samples};
  }
  if (touch) await target.tap();
  else await page.mouse.click(nextX,y);
  await sample('second-click');
  if (hover.tooltip && samples.slice(2).some(s => !s.tooltip || Math.abs(s.tooltip.x-hover.tooltip.x) > tolerance || Math.abs(s.tooltip.y-hover.tooltip.y) > tolerance)) add('tooltip-shift','Tooltip moved or disappeared during pointer interaction');
  return {findings,samples};
}
