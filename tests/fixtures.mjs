const base = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:16px;font:16px Arial}button{font:inherit}p{max-width:60ch}table{border-collapse:collapse}td,th{text-align:left;padding:8px}article{padding:16px;border:1px solid;margin-bottom:8px}h2{margin:0 0 8px;font-size:20px}</style></head><body>';
const iconSize = 16;
const passingIconGap = 8;
const pages = {
  shift: bad => `<button id="save" onclick="document.querySelector('#status').style.height='${bad ? '80' : '20'}px';setTimeout(()=>document.querySelector('#status').style.height='20px',80)">Save</button><div id="status" style="height:20px">Ready</div><div id="sibling">Content below</div>`,
  error: bad => `<button onclick="document.querySelector('#error').style.visibility='visible'">Submit</button><div style="height:${bad ? '1600' : '0'}px"></div><div id="error" role="alert" style="visibility:hidden;height:30px">Please enter a title</div>`,
  alignment: bad => `<div><table style="${bad ? 'margin-left:60px;width:900px' : ''}"><tr><th>Title</th><th style="text-align:${bad ? 'left' : 'right'}">Count</th></tr><tr><td>Example</td><td style="text-align:right">42</td></tr></table></div><ul><li>One</li><li style="margin-left:${bad ? '30' : '0'}px">Two</li></ul>`,
  spacing: bad => `<article data-ui-component="card"><h2>One</h2><span>Content</span></article><article data-ui-component="card" style="padding:${bad ? '32' : '16'}px"><h2>Two</h2><span>Content</span></article><button><svg width="16" height="16" style="margin-right:${bad ? '0' : '8'}px" aria-hidden="true"><rect width="16" height="16"/></svg>Copy</button>`,
  'icon-label': bad => `<button style="display:inline-flex;align-items:center;gap:${bad ? 0 : passingIconGap}px"><svg width="${iconSize}" height="${iconSize}" aria-hidden="true"><rect width="${iconSize}" height="${iconSize}"/></svg><span>Copy</span></button>`,
  text: bad => `<div style="width:140px;${bad ? 'height:20px;overflow:hidden' : ''}"><p style="margin:0;${bad ? 'white-space:nowrap' : 'overflow-wrap:anywhere'}">AnExtremelyLongUnbrokenIdentifierThatNeedsToFit</p></div><button style="width:${bad ? '65' : '180'}px">Save changes</button>`,
  matrix: bad => `<style>.panel{${bad ? 'width:900px' : 'width:100%;max-width:900px'};padding:16px;border:1px solid}</style><div class="panel">Responsive panel</div>`,
};
export const edgeCases = {
  'loading-control': {check:'shift', render:bad => `<div style="width:300px;height:120px"><button id="load" style="width:100px" onclick="this.style.width='${bad ? '180' : '100'}px'">Load</button></div>`},
  'nonactionable-controls': {goodOnly:true, render:() => `<button style="visibility:hidden">Hidden</button><fieldset disabled><input value="Disabled"></fieldset><div aria-disabled="true"><button>Disabled action</button></div><input readonly value="Read only"><button id="action" onclick="this.dataset.clicked='yes'">Continue</button>`},
  'custom-slider': {check:'shift', render:bad => `<div id="slider" role="slider" tabindex="0" onkeydown="this.dataset.changed='yes';document.querySelector('#content').style.marginLeft='${bad ? '40' : '0'}px'">Volume</div><div id="content">Content</div>`},
  'column-padding': {check:'alignment', render:bad => `<table><tr><th>Title</th></tr><tr><td style="padding-left:${bad ? '24' : '8'}px">Example</td></tr></table>`},
  'title-content-gap': {check:'spacing', render:bad => `<article data-ui-component="gap"><h2>Card</h2><div>Content</div></article><article data-ui-component="gap"><h2 style="margin-bottom:${bad ? '32' : '8'}px">Card</h2><div>Content</div></article>`},
  'stacked-rows': {check:'alignment', render:bad => `<style>th,td{display:${bad ? 'table-cell' : 'block'};text-align:left}thead tr{display:${bad ? 'table-row' : 'flex'};flex-wrap:wrap}</style><table style="width:200px"><thead><tr><th>Name</th><th style="padding-left:24px">Version</th><th>Last read at</th></tr></thead><tbody><tr><td>Desk</td><td>1.0.0</td><td>Today</td></tr></tbody></table>`},
  'natural-column-width': {goodOnly:true, render:() => `<table><tr><th>Description</th><th style="text-align:right">Count</th></tr><tr><td>A naturally sized column needs enough room for this complete description</td><td style="text-align:right">42</td></tr><tr><td>X</td><td style="text-align:right">7</td></tr></table>`},
  'table-spans': {goodOnly:true, render:() => `<table><tr><th colspan="2">Group</th><th style="text-align:right">Count</th></tr><tr><td rowspan="2">Alpha</td><td>Beta</td><td style="text-align:right">42</td></tr><tr><td>Gamma</td><td style="text-align:right">7</td></tr><tr><td colspan="2">Combined</td><td style="text-align:right">9</td></tr></table>`},
  'nested-table': {goodOnly:true, render:() => `<table><tr><td><table><tr><th>Label</th><th style="text-align:right">Count</th></tr><tr><td>Nested</td><td style="text-align:right">42</td></tr></table></td></tr></table>`},
  'wrapped-icon': {check:'spacing', render:bad => `<button style="display:inline-flex;align-items:center;gap:${bad ? 0 : passingIconGap}px"><span><svg width="${iconSize}" height="${iconSize}" aria-hidden="true"><rect width="${iconSize}" height="${iconSize}"/></svg></span><span>Copy</span></button>`},
  'inline-orphan': {check:'text', render:bad => `<p style="font:16px monospace;width:${bad ? '8' : '15'}ch">One two <a href="#same">three</a></p>`},
  'ignored-alert': {check:'error', render:bad => `<button onclick="document.querySelector('#ignored').style.visibility='visible';${bad ? "document.querySelector('#error').style.visibility='visible'" : ''}">Submit</button><div data-ui-check-ignore><div id="ignored" role="alert" style="position:absolute;top:1800px;visibility:hidden">Ignored alert</div></div><div id="error" role="alert" style="position:absolute;top:1900px;visibility:hidden">Enter a title</div>`},
  'expected-disclosure': {check:'shift', render:bad => `<details id="details" ontoggle="document.querySelector('#outside').style.left='${bad ? '200' : '20'}px'"><summary>Details</summary><div>More information</div></details><div id="following">Following content<div id="outside" style="position:fixed;left:20px;bottom:10px">Outside</div></div>`},
  'status-replacement': {check:'shift', render:bad => `<button onclick="document.querySelector('#status').outerHTML='<div id=status style=height:${bad ? '80' : '20'}px>Ready</div>'">Save</button><div id="status" style="height:20px">Ready</div><div id="following">Following content</div>`},
};
export const checks = Object.keys(pages);
export function fixture(check, bad) {
  const render = pages[check] ?? edgeCases[check]?.render;
  if (!render) throw new Error(`Unknown fixture: ${check}`);
  return `${base}${render(bad)}</body></html>`;
}
