const base = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:16px;font:16px Arial}button{font:inherit}p{max-width:60ch}table{border-collapse:collapse}td,th{text-align:left;padding:8px}article{padding:16px;border:1px solid;margin-bottom:8px}h2{margin:0 0 8px;font-size:20px}</style></head><body>';
const pages = {
  shift: bad => `<button id="save" onclick="document.querySelector('#status').style.height='${bad ? '80' : '20'}px';setTimeout(()=>document.querySelector('#status').style.height='20px',80)">Save</button><div id="status" style="height:20px">Ready</div><div id="sibling">Content below</div>`,
  error: bad => `<button onclick="document.querySelector('#error').style.visibility='visible'">Submit</button><div style="height:${bad ? '1600' : '0'}px"></div><div id="error" role="alert" style="visibility:hidden;height:30px">Please enter a title</div>`,
  alignment: bad => `<div><table style="${bad ? 'margin-left:60px;width:900px' : ''}"><tr><th>Title</th><th style="text-align:${bad ? 'left' : 'right'}">Count</th></tr><tr><td>Example</td><td style="text-align:right">42</td></tr></table></div><ul><li>One</li><li style="margin-left:${bad ? '30' : '0'}px">Two</li></ul>`,
  spacing: bad => `<article data-ui-component="card"><h2>One</h2><span>Content</span></article><article data-ui-component="card" style="padding:${bad ? '32' : '16'}px"><h2>Two</h2><span>Content</span></article><button><svg width="16" height="16" style="margin-right:${bad ? '0' : '8'}px" aria-hidden="true"><rect width="16" height="16"/></svg>Copy</button>`,
  text: bad => `<div style="width:140px;${bad ? 'height:20px;overflow:hidden' : ''}"><p style="margin:0;${bad ? 'white-space:nowrap' : 'overflow-wrap:anywhere'}">AnExtremelyLongUnbrokenIdentifierThatNeedsToFit</p></div><button style="width:${bad ? '65' : '180'}px">Save changes</button>`,
  matrix: bad => `<style>.panel{${bad ? 'width:900px' : 'width:100%;max-width:900px'};padding:16px;border:1px solid}</style><div class="panel">Responsive panel</div>`,
};
export const checks = Object.keys(pages);
export function fixture(check, bad) {
  if (!pages[check]) throw new Error(`Unknown fixture: ${check}`);
  return `${base}${pages[check](bad)}</body></html>`;
}
