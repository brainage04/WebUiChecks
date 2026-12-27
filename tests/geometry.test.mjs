import './fonts.mjs';
import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {defaults,inspectPage} from '../audit.mjs';
import {auditUx,defaultMatrix} from '../index.mjs';

let browser;
before(async () => { browser = await chromium.launch({headless:true,args:['--disable-gpu'],executablePath:process.env.CHROMIUM_PATH}); });
after(async () => browser?.close());

const document = body => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page</title>
  <style>*{box-sizing:border-box}body{margin:8px;font:16px/1.5 monospace}button,input{font:inherit}td,th{padding:8px;text-align:left}</style><body>${body}</body></html>`;
const viewports = [
  {viewport:{width:1280,height:800}},
  {viewport:{width:1600,height:900}},
  {viewport:{width:390,height:844},hasTouch:true,isMobile:true},
];
const everywhere = async run => {
  for (const context of viewports) {
    const page = await browser.newPage(context);
    try { await run(page,JSON.stringify(context.viewport)); }
    finally { await page.close(); }
  }
};
const inspect = async (page,body) => {
  await page.setContent(document(body));
  return page.evaluate(inspectPage,defaults);
};

const buttons = margin => `<div style="display:flex"><button id="save" style="width:100px">Save</button><button id="cancel" style="width:100px;margin-left:${margin}px">Cancel</button></div>`;
const panel = 'height:60px;border:1px solid';
const table = (display,cells = ['Name','Desk']) => `<style>thead,tbody{display:${display}}</style><table style="border-spacing:0"><thead><tr><th id="head">${cells[0]}</th><th>State</th></tr></thead><tbody><tr><td>${cells[1]}</td><td id="state">Fine</td></tr></tbody></table>`;
const cut = 'width:80px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';

const clamped = title => `<p id="note" ${title} style="margin:0;width:120px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">Underground water runs deep</p>`;
const icons = left => `<div style="position:relative;height:40px">${['first','second'].map((id,index) => `<button id="${id}" aria-label="${id}" style="position:absolute;top:0;left:${index*left}px;width:32px;height:32px"></button>`).join('')}</div>`;
const row = padding => `<tr><td style="padding-left:${padding}px">Desk</td><td>Fine</td></tr>`;
const cover = tag => `<div style="position:relative;width:200px"><p id="under" style="margin:0">Words</p><${tag} id="cover" aria-label="Open" style="position:absolute;inset:0;width:100%"></${tag.split(' ')[0]}></div>`;
const beside = gap => `<div title="Underground water" style="${cut};position:relative;width:160px;padding-right:70px">Underground water${['first','second'].map((id,index) => `<button id="${id}" aria-label="${id}" style="position:absolute;top:0;right:${index*gap}px;width:32px;height:24px"></button>`).join('')}</div>`;
const pinned = right => `<div id="note" title="Underground water" style="${cut};position:fixed;top:0;right:${right}px;width:160px;padding-right:70px">Underground water</div>`;

test('only a clamp that cuts lines excuses clipping and an orphan',() => everywhere(async (page,size) => {
  const note = clamped('title="Underground water runs deep"');
  for (const style of ['display:block;height:48px','height:48px;-webkit-line-clamp:3','height:24px']) {
    const found = await inspect(page,note.replace('clamp:2',`clamp:2;${style}`));
    assert.ok(found.some(item => /vertically/.test(item.message)),`${size} ${style}`);
    assert.ok(found.some(item => /orphan/.test(item.message)),`${size} ${style}`);
  }
  assert.deepEqual(await inspect(page,note),[],size);
  assert.deepEqual(await inspect(page,note.replace('margin:0','padding-bottom:8px')),[],size);
}));

for (const position of ['fixed','absolute']) test(`${position} icons escape only unrelated overflow boxes`,() => everywhere(async (page,size) => {
  const icons = container => `<div style="overflow:hidden;height:32px;${container}">${['first','second'].map(id => `<button id="${id}" aria-label="${id}" style="position:${position};top:80px;left:-12px;width:32px;height:32px"></button>`).join('')}</div>`;
  const found = await inspect(page,icons(''));
  assert.ok(found.some(item => item.selector === '#first' && /cut off by 12px/.test(item.message)),size);
  assert.ok(found.some(item => item.check === 'overlap' && /#second/.test(item.message)),size);
  assert.deepEqual(await inspect(page,icons(position === 'fixed' ? 'transform:translateZ(0)' : 'position:relative')),[],size);
}));

test('only a referenced tooltip with the complete label excuses an ellipsis',() => everywhere(async (page,size) => {
  const label = `<div id="note" style="${cut}" aria-describedby="tip">Underground water</div>`;
  const tip = '<span hidden id="tip" role="tooltip">Underground water</span>';
  for (const bad of ['',tip.replace(' water',''),tip.replace('role="tooltip"','')]) {
    const found = await inspect(page,label + bad);
    assert.ok(found.some(item => item.selector === '#note' && /horizontally/.test(item.message)),size);
  }
  assert.deepEqual(await inspect(page,label + tip),[],size);
}));

const planted = {
  'words in a boxless wrapper under a button':{
    bad:cover('button').replace('margin:0','display:contents'),
    good:cover('button').replace('margin:0','display:contents;visibility:hidden'),
    finding:{check:'overlap',selector:'#under',message:/#cover by /},
  },
  'words in a boxless wrapper beyond the left edge':{
    bad:'<div style="margin-left:-20px"><span id="out" style="display:contents">Words</span></div>',
    good:'<div><span style="display:contents">Words</span></div>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px/},
  },
  'buttons on each other':{
    bad:buttons(-24),good:buttons(8),
    finding:{check:'overlap',selector:'#save',message:/#cancel by 24 × 30px: 8,8 to 108,38 and 84,8 to 184,38/},
  },
  'text that runs into the next column':{
    bad:'<div style="display:flex;white-space:nowrap"><span id="name" style="width:40px">Underground</span><span id="value">70</span></div>',
    good:'<div style="display:flex;white-space:nowrap;gap:8px"><span id="name">Underground</span><span id="value">70</span></div>',
    finding:{check:'overlap',selector:'#name',message:/#value by 20 × 19px/},
  },
  'cards on each other':{
    bad:`<div id="one" style="${panel}"></div><div id="two" style="${panel};margin-top:-10px"></div>`,
    good:`<div id="one" style="${panel}"></div><div id="two" style="${panel};margin-top:-1px"></div>`,
    finding:{check:'overlap',selector:'#one',message:/#two by \d+ × 10px/},
  },
  'a close button on a title':{
    bad:'<div style="position:relative;width:200px"><h2 id="title" style="margin:0;white-space:nowrap">A long title</h2><button id="close" style="position:absolute;top:0;right:0;width:100px;background:#fff">Close</button></div>',
    good:'<div style="position:relative;width:200px"><h2 id="title" style="margin:0">Title</h2><button id="close" style="position:absolute;top:0;right:0;width:100px;background:#fff">Close</button></div>',
    finding:{check:'overlap',selector:'#title',message:/#close by /},
  },
  'a page wider than its window':{
    bad:'<div><div id="wide" style="width:1700px">Wide</div></div>',
    good:'<div style="overflow-x:auto"><div id="wide" style="width:1700px">Wide</div></div>',
    finding:{check:'text',selector:'#wide',message:/^Page is 1708px wide in a \d+px window: .* 8,8 to 1708,32/},
  },
  'a page whose overflow is hidden':{
    bad:'<style>html,body{overflow-x:hidden}</style><div id="wide" style="width:1700px">Wide</div>',
    good:'<style>html,body{overflow-x:hidden}</style><div id="wide">Wide</div>',
    finding:{check:'text',selector:'#wide',message:/^Page is /},
  },
  'a cell that cuts its text off':{
    bad:`<table style="table-layout:fixed;width:80px"><tr><td id="cell" style="${cut}">Underground water</td></tr></table>`,
    good:`<table style="table-layout:fixed;width:80px"><tr><td id="cell" title="Underground water" style="${cut}">Underground water</td></tr></table>`,
    finding:{check:'text',selector:'#cell',message:/ needs \d+px in 80px: /},
  },
  'a title does not excuse text that spills over':{
    bad:'<div id="note" title="Underground water" style="width:80px;white-space:nowrap;text-overflow:ellipsis">Underground water</div>',
    good:`<div id="note" title="Underground water" style="${cut}">Underground water</div>`,
    finding:{check:'text',selector:'#note',message:/horizontally/},
  },
  'an ellipsis that a block inside it does not get':{
    bad:`<div id="note" title="Underground water" style="${cut}"><p style="margin:0;width:200px">Underground water</p></div>`,
    good:`<div id="note" title="Underground water" style="${cut}"><b>Underground water</b></div>`,
    finding:{check:'text',selector:'#note',message:/horizontally/},
  },
  'an empty button over words':{
    bad:cover('button'),good:cover('a href="#a"'),
    finding:{check:'overlap',selector:'#under',message:/#cover by /},
  },
  'a fixed button beyond the left edge':{
    bad:'<button id="out" style="position:fixed;left:-12px">Menu</button>',good:'<button style="position:fixed;left:0">Menu</button>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px at the left edge/},
  },
  'a fixed button beyond the left edge of a page that reads leftwards':{
    bad:'<script>document.documentElement.dir = "rtl"</script><button id="out" style="position:fixed;left:-12px">Menu</button>',
    good:'<script>document.documentElement.dir = "rtl"</script><button style="position:fixed;left:0">Menu</button>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px at the left edge/},
  },
  'a fixed button beyond the right edge':{
    bad:'<button id="out" style="position:fixed;right:-12px">Menu</button>',good:'<button style="position:fixed;right:0">Menu</button>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px at the right edge/},
  },
  'an ellipsis that a flex box does not draw':{
    bad:`<div id="note" title="Underground water" style="${cut};display:flex">Underground water</div>`,
    good:`<div id="note" title="Underground water water" style="${cut};width:120px;padding-right:50px;position:relative">Underground water <i style="position:absolute;right:0;top:0">water</i></div>`,
    finding:{check:'text',selector:'#note',message:/horizontally/},
  },
  'an ellipsis that an inline block does not get':{
    bad:`<div id="note" title="Underground water" style="${cut}"><span style="display:inline-block;width:200px">Underground water</span></div>`,
    good:`<div id="note" title="Underground water" style="${cut}"><span>Underground water</span></div>`,
    finding:{check:'text',selector:'#note',message:/horizontally/},
  },
  'a last word alone under a clamp that cuts nothing':{
    bad:clamped('').replace('clamp:2','clamp:3'),good:clamped('').replace('clamp:2','clamp:3').replace('width:120px','width:200px'),
    finding:{check:'text',selector:'#note',message:/orphan/},
  },
  'a block that no ellipsis keeps out of the padding':{
    bad:beside(34).replace('">Underground water','"><div id="block" style="margin-left:100px;width:50px">OK</div>'),
    good:beside(34).replace('">Underground water','"><div id="block" style="width:50px">OK</div>'),
    finding:{check:'overlap',selector:'#block',message:/#second by /},
  },
  'icon buttons beside an ellipsis':{
    bad:beside(0),good:beside(34),
    finding:{check:'overlap',selector:'#first',message:/#second by 32 × 24px/},
  },
  'a fixed label beyond the edge':{
    bad:pinned(-90),good:pinned(-70),
    finding:{check:'text',selector:'#note',message:/cut off by 20px at the right edge/},
  },
  'lines cut off without the whole text at hand':{
    bad:clamped(''),good:clamped('title="Underground water runs deep"'),
    finding:{check:'text',selector:'#note',message:/vertically/},
  },
  'a wide element beside a wider one that is left out':{
    bad:'<div data-ui-check-ignore style="width:1900px">Left out</div><div id="wide" style="width:1700px">Wide</div>',
    good:'<div data-ui-check-ignore style="width:1900px">Left out</div><div id="wide">Wide</div>',
    finding:{check:'text',selector:'#wide',message:/^Page is /},
  },
  'words beyond the left edge':{
    bad:'<p id="out" style="margin-left:-20px">Words</p>',
    good:'<p style="position:absolute;left:-999px">Words</p><p>Words</p>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px at the left edge/},
  },
  'words beyond the right edge of a page that reads leftwards':{
    bad:'<div dir="rtl"><script>document.documentElement.dir = "rtl"</script><p id="out" style="margin-right:-20px">Words</p></div>',
    good:'<div dir="rtl"><script>document.documentElement.dir = "rtl"</script><p>Words</p></div>',
    finding:{check:'text',selector:'#out',message:/cut off by 12px at the right edge/},
  },
  'icon buttons in one place':{
    bad:icons(0),good:icons(40),
    finding:{check:'overlap',selector:'#first',message:/#second by 32 × 32px/},
  },
  'one padded cell among many':{
    bad:`<table>${row(8)}${row(24)}${row(8)}</table>`,good:`<table>${row(8)}${row(8)}${row(8)}</table>`,
    finding:{check:'alignment',selector:'tbody > tr:nth-child(2) > td:nth-child(1)',message:/ is 16px from tbody > tr:nth-child\(\d\) > td:nth-child\(1\) at /},
  },
  'headers that stand off their column':{
    bad:table('block',['Name','A long description']),good:table('table-row-group',['Name','A long description']),
    finding:{check:'alignment',selector:/^#state$/,message:/is off its column by 1\d\d(\.\d)?px/},
  },
  'headers without text off their column':{
    bad:table('block',['','A long description']).replace('State','<svg width="8" height="8"></svg>'),
    good:table('table-row-group',['','A long description']).replace('State','<svg width="8" height="8"></svg>'),
    finding:{check:'alignment',selector:'#state',message:/is off its column by /},
  },
};

for (const [name,{bad,good,finding}] of Object.entries(planted)) test(`${name} is found on every screen`,() => everywhere(async (page,size) => {
  const found = await inspect(page,bad);
  assert.ok(found.some(({check,selector,message}) => check === finding.check && (selector === finding.selector || finding.selector.test?.(selector)) && finding.message.test(message)),`${size}: ${JSON.stringify(found,null,1)}`);
  assert.deepEqual(await inspect(page,good),[],size);
}));

const intended = {
  'an open menu':'<div style="position:relative"><button>Open</button><ul style="position:absolute;top:30px;left:0;margin:0;padding:0;list-style:none;background:#fff"><li><button>Rename</button></li></ul></div><p>Words under the menu</p>',
  'a header that stays in place':'<header style="position:sticky;top:0"><a href="#a">Home</a></header><p style="margin-top:-24px">Words under it</p>',
  'a bar fixed over what scrolls under it':'<nav style="position:fixed;top:8px"><a href="#a">Home</a></nav><p>Words under it</p>',
  'a badge on a button':'<div style="position:relative;width:100px"><button style="width:100px">Inbox</button><b style="position:absolute;top:-4px;right:0;background:#fdd">3</b></div>',
  'a button inside a field':'<div style="position:relative;width:200px"><input aria-label="Password" style="width:200px;padding:4px 64px 4px 4px"><button style="position:absolute;right:2px;top:2px">Show</button></div>',
  'a label over its field':'<div style="position:relative"><label for="mail" style="position:absolute;left:8px;top:4px">Mail</label><input id="mail"></div>',
  'a link over a whole card':'<div style="position:relative"><h2>Title</h2><a href="#a" aria-label="Title" style="position:absolute;inset:0"></a></div>',
  'links on lines set close together':'<p style="width:12ch;line-height:1"><a href="#a">First words</a> <a href="#b">Other words</a> <a href="#c">Final words</a></p>',
  'links with room to tap on lines below each other':'<p style="width:12ch"><a href="#a" style="padding:8px 0">First words</a> <a href="#b" style="padding:8px 0">Other words</a></p>',
  'layers of one grid cell':`<div style="display:grid"><div style="grid-area:1/1;${panel}"></div><div style="grid-area:1/1;${panel}"></div></div>`,
  'what scrolls out of its own box':'<div style="height:40px;overflow:auto"><button>One</button><br><button>Two</button><br><button>Three</button></div><button>Below</button>',
  'an overlap that the page declares':buttons(-24).replace('id="cancel"','data-ui-overlap'),
};
for (const [name,body] of Object.entries(intended)) test(`${name} is no overlap`,() => everywhere(async (page,size) => {
  assert.deepEqual(await inspect(page,body),[],size);
}));

test('a phone finds a page that is only a little too wide',async () => {
  const page = await browser.newPage(viewports.at(-1));
  try {
    const [finding] = await inspect(page,'<div id="wide" style="width:600px">Wide</div>');
    assert.equal(finding?.selector,'#wide');
  } finally { await page.close(); }
});

test('text cut in an inline block is reported once, and not over what stands beside it',() => everywhere(async (page,size) => {
  for (const display of ['inline','block']) {
    const found = await inspect(page,beside(34).replace('">Underground water',`">See <span style="display:inline-block;width:200px"><span style="display:${display}">Underground water</span></span>`).replace('title="','title="See '));
    assert.deepEqual(found.map(({check}) => check),['text'],`${size}: ${JSON.stringify(found)}`);
  }
}));

test('a box under an ellipsis is drawn into the padding only when it starts its line',() => everywhere(async (page,size) => {
  const icon = '<i style="display:inline-block;width:16px;height:16px"><b style="display:block">i</b></i>';
  const box = '<span style="display:inline-block;width:140px"><span id="word" style="display:block;margin-left:100px;width:40px">OK</span></span>';
  const wraps = 'white-space:normal';
  for (const [before,isDrawn,style = ''] of [['',true],[icon.replace('style="','style="position:absolute;'),true],[`${icon}<br>`,true],['See ',true,wraps],['See ',false],[`See ${icon.replace('style="','style="position:absolute;')}`,false],[icon,false],[`<b>${icon}</b>`,false]]) {
    const found = await inspect(page,beside(34).replaceAll('height:24px','height:48px').replace('padding-right',`${style};padding-right`).replace('">Underground water',`">${before}${box}`));
    assert.equal(found.some(({check,selector}) => check === 'overlap' && selector === '#word'),isDrawn,`${size} ${before} ${style}: ${JSON.stringify(found)}`);
  }
}));

test('words scrolled inside their own box are in reach',() => everywhere(async (page,size) => {
  await page.setContent(document('<div id="box" style="width:200px;overflow-x:auto;white-space:nowrap">A long line of words that scrolls in its box</div>'));
  await page.locator('#box').evaluate(box => box.scrollTo({left:80}));
  assert.deepEqual(await page.evaluate(inspectPage,defaults),[],size);
}));

test('one of many like elements is named by its place',async () => {
  const page = await browser.newPage();
  try {
    const [{selector}] = await inspect(page,`<div class="row"><button>One</button></div><div id="last">${buttons(-24).replaceAll(/ id="\w+"/g,'')}</div>`);
    assert.equal(await page.locator(selector).textContent(),'Save');
  } finally { await page.close(); }
});

test('a label is cut only where the page cuts it',async () => {
  const page = await browser.newPage();
  const pairs = async label => {
    await page.setContent(document(`<div id="pair" data-ui-pair style="display:flex;gap:40px;width:200px;white-space:nowrap">${label}<b>70</b></div>`));
    return (await auditUx(page)).findings.filter(({check}) => check === 'pair-gap').map(({selector}) => selector);
  };
  try {
    assert.deepEqual(await pairs('<span style="width:80px;flex:none">Underground water</span>'),['#pair']);
    assert.deepEqual(await pairs('<span style="width:80px;flex:none;overflow:hidden"><i>Underground water</i></span>'),[]);
    assert.deepEqual(await pairs('<span style="width:80px;flex:none;overflow:hidden;border-right:30px solid;margin-right:-30px">Underground water</span>'),[]);
  } finally { await page.close(); }
});

test('the default matrix has the screens that the site is used on',() => {
  for (const {viewport:{width,height}} of viewports) assert.ok(defaultMatrix.some(geometry => geometry.width === width && geometry.height === height && geometry.zoom === 1),`${width}x${height}`);
});
