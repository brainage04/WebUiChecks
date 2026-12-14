const head = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:16px;font:16px Arial}button{font:inherit;padding:8px 12px}.filler{height:900px;background:#eee}</style></head><body>';
const imageWidth = 600;
const imageHeight = 300;

export const loadPages = {
  'image-shift': {shift: true, expected: /Layout shifts by/, render: bad => `<h1>Title</h1><img src="/slow.svg" alt="Chart" ${bad ? '' : `width="${imageWidth}" height="${imageHeight}" style="max-width:100%;height:auto"`}><div class="filler">Content below</div>`},
  'late-banner': {shift: true, expected: /Layout shifts by/, render: bad => `<div id="slot" style="${bad ? '' : `height:${imageHeight}px`}"></div><div class="filler">Content below</div><script>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(()=>{const s=document.querySelector('#slot');s.style.height='${imageHeight}px';s.textContent='Banner'},600)))</script>`},
  'setup-expansion': {shift: true, setup: page => page.locator('#expand').click(), expected: /Layout shifts by/, render: bad => `<div id="slot" style="${bad ? '' : `height:${imageHeight}px`}"></div><button id="expand" onclick="document.querySelector('#more').hidden=false">More</button><div id="more" hidden style="height:${imageHeight}px"></div><div class="filler">Content below</div><script>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(()=>{const s=document.querySelector('#slot');s.style.height='${imageHeight}px';s.textContent='Banner'},600)))</script>`},
  'http-error': {expected: /HTTP 404/, render: bad => `<h1>Title</h1>${bad ? '<img src="/missing.png" alt="">' : ''}<p>Content</p>`},
  'request-failure': {expected: /Request failed/, render: bad => `<h1>Title</h1>${bad ? '<script src="/reset.js"></script>' : ''}<p>Content</p>`},
  'uncaught-error': {expected: /Uncaught error: Error: boom/, render: bad => `<h1>Title</h1>${bad ? '<script>throw new Error("boom")</script>' : ''}<p>Content</p>`},
  'console-error': {expected: /Console error: bad state/, render: bad => `<h1>Title</h1>${bad ? '<script>console.error("bad state")</script>' : ''}<p>Content</p>`},
};

export const touchPages = {
  'small-neighbours': {render: bad => `<div>${[1,2,3].map(index => `<button aria-label="Action ${index}" style="width:${bad ? 16 : 44}px;height:${bad ? 16 : 44}px;padding:0;margin:${bad ? 2 : 4}px"></button>`).join('')}</div>`},
  'adjacent-links': {render: bad => `<nav>${[1,2,3].map(index => `<a href="#p${index}" style="${bad ? '' : 'padding:12px 16px;display:inline-block'}">${'ABC'[index - 1]}</a>`).join(bad ? ' ' : '')}</nav>`},
  'heading-nav': {render: bad => `<nav><h2>Pages</h2>${[1,2,3].map(index => `<a href="#q${index}" style="${bad ? '' : 'padding:12px 16px;display:inline-block'}">${'ABC'[index - 1]}</a>`).join(bad ? ' ' : '')}</nav>`},
  'hidden-label-nav': {render: bad => `<nav>${bad ? '<span style="visibility:hidden">Pages</span>' : ''}${[1,2,3].map(index => `<a href="#r${index}" style="${bad ? '' : 'padding:12px 16px;display:inline-block'}">${'ABC'[index - 1]}</a>`).join(bad ? ' ' : '')}</nav>`},
  'isolated-small': {goodOnly: true, render: () => `<button aria-label="Close" style="width:16px;height:16px;padding:0;margin:40px"></button><p>Read the <a href="#x">documentation</a> before starting.</p>`},
};

export const keyboardPages = {
  'no-focus-ring': {expected: /no visible focus indicator/, render: bad => `<style>button{outline:none}${bad ? '' : 'button:focus-visible{outline:3px solid #06c;outline-offset:2px}'}</style><button>First</button> <button>Second</button>`},
  'div-click': {expected: /cannot be reached with the keyboard/, render: bad => bad ? '<div onclick="this.dataset.opened=1" style="cursor:pointer;padding:8px">Open menu</div>' : '<button onclick="this.dataset.opened=1">Open menu</button>'},
  'tabindex-removed': {expected: /removed from the tab order/, render: bad => `<button ${bad ? 'tabindex="-1"' : ''}>Save</button><button>Cancel</button>`},
  'positive-tabindex': {expected: /Positive tabindex/, render: bad => `<button ${bad ? 'tabindex="2"' : ''}>Save</button><button>Cancel</button>`},
  'div-focusable': {expected: /Focusable <div> has no role/, render: bad => bad ? '<div tabindex="0">Menu</div>' : '<div tabindex="0" role="button">Menu</div>'},
  'unnamed-control': {expected: /no accessible name/, render: bad => `<button ${bad ? '' : 'aria-label="Close"'} style="width:40px;height:40px"><svg width="16" height="16" aria-hidden="true"><rect width="16" height="16"/></svg></button>`},
  trap: {expected: /Focus is trapped/, render: bad => `<button id="a">A</button><button id="b">B</button><button id="c">C</button>${bad ? `<script>for(const id of ['a','b'])document.getElementById(id).addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();document.getElementById(id==='a'?'b':'a').focus()}})</script>` : ''}`},
  'focus-lost': {expected: /Focus is lost after/, render: bad => `<button>A</button><button ${bad ? 'onfocus="this.remove()"' : ''}>B</button><button>C</button>`},
  'activation-lost': {expected: /Focus is lost after activating/, render: bad => `<button id="remove" onclick="${bad ? '' : "document.querySelector('#other').focus();"}this.remove()">Remove</button><button id="other">Other</button>`},
  'dialog-focus': {expected: /opened but focus stayed outside/, render: bad => bad
    ? `<button id="open" onclick="document.querySelector('#dlg').hidden=false">Open</button><div id="dlg" role="dialog" aria-modal="true" aria-label="Settings" hidden style="border:1px solid;padding:16px"><button id="done" onclick="document.querySelector('#dlg').hidden=true">Done</button></div>`
    : `<button id="open" onclick="document.querySelector('#dlg').showModal()">Open</button><dialog id="dlg" aria-label="Settings"><button id="done" onclick="this.closest('dialog').close()">Done</button></dialog>`},
  'button-in-disclosure': {goodOnly: true, render: () => '<details open><summary>More</summary><button id="save" onclick="this.dataset.saved=1">Save</button></details>'},
  'select-name': {expected: /no accessible name/, render: bad => `${bad ? '' : '<label for="s">Colour</label>'}<select id="s"><option>Red</option><option>Blue</option></select><textarea aria-label="Notes">Initial</textarea>`},
  'expanded-stays': {expected: /aria-expanded stays/, render: bad => `<button aria-expanded="false" aria-controls="panel" onclick="${bad ? '' : "this.setAttribute('aria-expanded','true');document.querySelector('#panel').hidden=false"}">Details</button><div id="panel" hidden>More</div>`},
  'popup-inert': {expected: /neither opens nor closes/, render: bad => `<button aria-haspopup="menu" ${bad ? '' : `onclick="document.querySelector('#m').hidden=false"`}>Menu</button><ul id="m" role="menu" hidden><li role="menuitem">One</li></ul>`},
  'popup-attribute-only': {expected: /neither opens nor closes/, render: bad => `<button aria-haspopup="menu" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');${bad ? '' : "document.querySelector('#m').hidden=false"}" onkeydown="if(event.key==='Escape'){this.setAttribute('aria-expanded','false');document.querySelector('#m').hidden=true}">Menu</button><ul role="menu" id="m" hidden><li role="menuitem">One</li></ul>`},
  'popup-wrong-role': {expected: /neither opens nor closes a visible menu/, render: bad => `<button aria-haspopup="menu" aria-expanded="false" aria-controls="m" onclick="this.setAttribute('aria-expanded','true');document.querySelector('#m').hidden=false" onkeydown="if(event.key==='Escape'){this.setAttribute('aria-expanded','false');document.querySelector('#m').hidden=true}">Menu</button><div id="m" ${bad ? '' : 'role="menu"'} hidden><p role="${bad ? 'note' : 'none'}">One</p></div>`},
  'popup-closes-from-setup': {setup: page => page.locator('#toggle').click(), expected: /neither opens nor closes/, render: bad => `<button id="toggle" aria-haspopup="menu" aria-expanded="false" onclick="const m=document.querySelector('#m');m.hidden=${bad ? 'false' : '!m.hidden'};this.setAttribute('aria-expanded',String(!m.hidden))">Menu</button><ul id="m" role="menu" hidden><li role="menuitem">One</li></ul>`},
  'popup-working': {goodOnly: true, render: () => `<button aria-haspopup="menu" aria-expanded="false" aria-controls="m" onclick="this.setAttribute('aria-expanded','true');document.querySelector('#m').hidden=false" onkeydown="if(event.key==='Escape'){this.setAttribute('aria-expanded','false');document.querySelector('#m').hidden=true}">Menu</button><ul id="m" role="menu" hidden><li role="menuitem">One</li></ul>`},
  'dialog-expanded': {goodOnly: true, render: () => `<button id="open" aria-haspopup="dialog" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.querySelector('#dlg').showModal()">Open</button><dialog id="dlg" aria-label="Settings" onclose="document.querySelector('#open').setAttribute('aria-expanded','false')"><button id="done" onclick="this.closest('dialog').close()">Done</button></dialog>`},
  'textarea-name': {expected: /no accessible name/, render: bad => `${bad ? '' : '<label for="t">Notes</label>'}<textarea id="t">Initial notes</textarea>`},
  'setup-modal': {goodOnly: true, setup: page => page.evaluate(() => document.querySelector('#dlg').showModal()), render: () => '<button id="behind">Behind</button><dialog id="dlg" aria-label="Settings"><button id="ok">OK</button></dialog>'},
  'modal-escape': {expected: /Tab leaves the modal/, render: bad => bad
    ? `<button id="open" onclick="const d=document.querySelector('#dlg');d.hidden=false;d.querySelector('button').focus()">Open</button><button>A</button><button>B</button><div id="dlg" role="dialog" aria-modal="true" aria-label="Settings" hidden><button id="done" onclick="document.querySelector('#dlg').hidden=true">Done</button></div>`
    : `<button id="open" onclick="document.querySelector('#dlg').showModal()">Open</button><button>A</button><button>B</button><dialog id="dlg" aria-label="Settings"><button id="done" onclick="this.closest('dialog').close()">Done</button></dialog>`},
  disclosure: {expected: /Disclosure does not toggle/, render: bad => `<details><summary ${bad ? 'onclick="event.preventDefault()"' : ''}>More</summary><p>Details</p></details>`},
  obscured: {expected: /covered by/, render: bad => `<button>First</button>${bad ? '<div style="position:fixed;inset:0;background:rgba(255,255,255,.01)"></div>' : ''}`},
};

export function page(body) { return `${head}${body}</body></html>`; }
export const slowImageDelayMs = 3000;
export const slowImage = `<svg xmlns="http://www.w3.org/2000/svg" width="${imageWidth}" height="${imageHeight}"><rect width="${imageWidth}" height="${imageHeight}" fill="#69c"/></svg>`;
