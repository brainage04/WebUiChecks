import './fonts.mjs';
import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {auditRoute} from '../index.mjs';
import {auditKeyboard} from '../keyboard.mjs';

const phoneWidth = 320;
const wrap = (body,style = '') => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Page</title><style>*{box-sizing:border-box}body{margin:8px;font:16px/1.5 monospace;color:#111;background:#fff}p,h1,h2,h3{margin:0}a,a:active{color:#024}${style}</style><body>${body}`;
const card = '.cards{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}.card{padding:16px;border:1px solid #777}';
const cards = short => `<div class="cards"><div class="card" id="tall" style="height:120px"><p>Allowed</p></div><div class="card" id="short" style="height:${short}px"><p>Not allowed</p></div></div>`;
const reveal = '<script>const seen=new IntersectionObserver(entries=>entries.forEach(entry=>entry.isIntersecting&&entry.target.classList.add("in")),{threshold:.2});document.querySelectorAll(".card").forEach(item=>seen.observe(item))</script>';
const fades = '.card{opacity:0;translate:0 20px;transition:opacity 200ms ease-out,translate 200ms ease-out}.card.in{opacity:1;translate:0 0}';
const hiddenText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
const centred = (...paddings) => `<div style="display:grid;gap:16px">${['One','Two'].map((name,index) => `<article class="wide" style="display:grid;height:160px;border:1px solid #777"><div style="display:flex;flex-direction:column;justify-content:center;padding:${paddings[index]}"><h2>${name}</h2><p>${'Words in a line. '.repeat(index*8+1)}</p></div></article>`).join('')}</div>`;
const showcase = (height,pill) => `<article class="show" style="border:1px solid #777"><div style="height:${height}px;background:#cde"></div><div style="padding:16px"><h3 style="display:inline-block">Duels</h3>${pill ? ' <span>New</span>' : ''}<p>Play</p></div></article>`;
const boxes = '<li style="border:1px solid #777;padding:8px">';

const faults = {
  'cards that fade in further down are measured': {
    check:'card-height',selector:'#short',
    bad:wrap(`<p style="margin-bottom:2000px">Above</p>${cards(90)}${reveal}`,card+fades),good:wrap(`<p style="margin-bottom:2000px">Above</p>${cards(120)}${reveal}`,card+fades),
  },
  'an empty line that keeps its height': {
    check:'blank-space',selector:'#file',
    bad:wrap('<p>Above</p><p id="file" style="min-height:22px" aria-live="polite"></p><p>Below</p>'),
    good:wrap('<p>Above</p><p id="file" aria-live="polite"></p><p>Below</p><div style="height:20px;background:#ccc"></div><div style="height:20px;border-top:1px solid #777"></div>'),
  },
  'button padding differs between its axes': {
    check:'axis-spacing',selector:'#go',
    bad:wrap('<a id="go" class="action-button" href="#go" style="display:inline-block;padding:9px 13px">Go</a>'),
    good:wrap('<a id="go" class="action-button" href="#go" style="display:inline-block;padding:11px">Go</a>'),
  },
  'a list item that starts further in than the others': {
    check:'alignment',selector:'ul',
    bad:wrap('<ul style="margin:0;list-style:none;padding:0"><li>One</li><li style="margin-left:12px">Two</li></ul>'),
    good:wrap('<ul style="margin:0;list-style:none;padding:0"><li>One</li><li>Two</li></ul>'),
  },
  'a title that starts lower in one card than in the other': {
    check:'spacing',selector:'article.show',
    bad:wrap(`<div style="display:grid;gap:16px">${showcase(100)}${showcase(100).replace('padding:16px','padding:24px 16px 16px')}</div>`),
    good:wrap(`<div style="display:grid;gap:16px">${showcase(100)}${showcase(100)}</div>`),
  },
  'content off the middle of a centred card': {
    check:'spacing',selector:'article.wide',bad:wrap(centred('20px 16px','40px 16px 0')),good:wrap(centred('20px 16px','20px 16px')),
  },
};
const disclosure = after => `<p id="above">Above</p><details id="more"><summary style="line-height:44px">More</summary><p>Inside</p></details><p id="below">Below</p>${after}`;
const facts = '<p style="width:180px">26.3 | fabric, neoforge | server-and-client | <span>unreleased</span></p>';
const clean = {
  'opening a disclosure moves what follows it': wrap(disclosure('')),
  'a list in a table cell starts at its marker': wrap('<table style="text-align:left;border-spacing:0"><tr><th style="padding:8px">Needed for</th></tr><tr><td style="padding:8px"><ul style="margin:0;padding-left:24px"><li>Cookies</li></ul></td></tr></table>'),
  'separators between facts are not words': wrap(facts),
  'a separator takes room between the last two words': wrap('<p style="width:23ch">26.3 | fabric | server-side | unreleased</p>'),
  'text laid over a picture': wrap('<div style="position:relative;isolation:isolate;height:200px"><div style="position:absolute;inset:0;z-index:-1"><canvas style="width:100%;height:100%"></canvas></div><p style="color:#fff">Words on a picture</p></div>'),
  'text over a moving picture that the checks leave alone': wrap('<div style="position:relative;isolation:isolate;height:200px"><canvas data-ui-check-ignore style="position:absolute;inset:0;z-index:-1;width:100%;height:100%"></canvas><p style="color:#fff">Words on a picture</p></div>'),
  'a link to a text file': wrap('<a style="display:inline-block;width:80px;height:44px" href="/licence.txt">Licence</a>'),
  'a card beside one that has not faded in yet': wrap('<div class="cards" style="grid-auto-rows:1fr;align-items:stretch"><div class="card"><p>Allowed</p></div><div class="card" style="opacity:0"><p>Not allowed, with the reasons why, on many lines</p></div></div>',card),
  'a list whose items stand side by side': wrap(`<ul style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0;padding:0">${boxes}Duels</li>${boxes}Races</li>${boxes}Arena</li></ul>`),
  'a table stacked for a phone': wrap('<table style="display:block"><tbody style="display:block">'+['Sodium','Lithium and more words'].map(name => `<tr style="display:block"><th scope="row" style="display:block;text-align:left">${name}</th><td style="display:block">Yes</td></tr>`).join('')+'</tbody></table>'),
  'a title under a picture of any height, beside a badge': wrap(`<div style="display:grid;gap:16px">${showcase(100)}${showcase(60,true)}</div>`),
  'a hidden select label and a hidden table head are not read as visible text': wrap(`<h2>Rates <span style="display:inline-block;width:56px;overflow:hidden"><label for="money" style="${hiddenText}">Currency of every price</label><select id="money" style="width:56px;height:44px"><option>AU</select></span></h2><div><table style="display:block;width:200px"><thead style="${hiddenText};display:block"><tr style="display:block"><th style="text-align:left">A long column heading that is only read aloud</table></div>`),
  'a select is as wide as its spaced text': wrap('<label>Rate</label><br><select aria-label="Rate" style="appearance:none;border:0;padding:0;width:92px;height:44px;letter-spacing:-2px;font:20px monospace"><option>AUD 12.00</select>'),
  'an empty line that shares its cell with other text': wrap('<div style="display:grid"><p style="grid-area:1/1">Client scripts live here</p><p style="grid-area:1/1" id="later"></p></div>'),
  'a sticky header stays put when a control scrolls the page': wrap('<header style="position:sticky;top:0;height:44px">Site</header><p style="margin-bottom:3000px">Above</p><button id="top" style="width:80px;height:44px;padding:0;border:0" onclick="scrollTo(0,0)">Top</button>'),
  'a colour is read after its transition': wrap('<button id="theme" class="on" style="width:80px;height:44px;padding:0;border:0" onclick="document.body.classList.toggle(\'dark\')">Theme</button><p>Words to read</p>','body,button,p{transition:color 280ms ease-out,background-color 280ms ease-out;transition-delay:250ms}.dark,.dark *{background:#111;color:#eee}'),
  'a link in a sentence keeps the height of its line': wrap('<p>The clip is from <a href="#more">a long livestream title</a> on his page.</p>'),
  'two last words that cannot share the line of a narrow block': wrap('<h1 style="font-size:24px">\n<span style="display:block;width:120px">Terminal style websites</span>\n</h1>'),
  'two last words that cannot share a line': wrap('<h1 style="font-size:40px">Terminal style websites</h1>'),
};

let server,browser,baseURL;
const pages = new Map();
before(async () => {
  for (const [name,{bad,good}] of Object.entries(faults)) { pages.set(`/${pages.size}`,bad); pages.set(`/${pages.size}`,good); faults[name].routes = [`/${pages.size-2}`,`/${pages.size-1}`]; }
  for (const [name,html] of Object.entries(clean)) { clean[name] = `/${pages.size}`; pages.set(clean[name],html); }
  pages.set('/smooth',wrap('<button id="first">First</button><p style="margin-bottom:4000px">Above</p><button id="last">Last</button><p style="margin-bottom:900px">Below</p>','html{scroll-behavior:smooth}'));
  pages.set('/licence.txt','-'.repeat(200));
  pages.set('/orphan',wrap('<p id="orphan">Three short words that then end alone.</p>','p{width:35ch}'));
  pages.set('/alone',wrap('<h2><a href="#project">Project</a></h2>'));
  pages.set('/keyboard',wrap(`<label style="display:block;position:relative;padding:20px"><span>Drop or paste a picture here</span><input type="file" aria-label="Picture" style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%)"></label><p>Read about all of <a href="#one">the first long link</a> and <a href="#two">the other one</a>.</p>`,'label:focus-within{background:#cde}'));
  pages.set('/grows',wrap('<button id="play" style="width:80px;height:44px;padding:0;border:0" onclick="this.style.width=\'60px\'">Play</button>'));
  server = createServer((request,response) => { response.setHeader('content-type',request.url.endsWith('.txt') ? 'text/plain' : 'text/html'); response.end(pages.get(request.url)); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
});
after(async () => { await browser?.close(); await new Promise(resolve => server.close(resolve)); });

async function findings(route,width = 640,routes,expectedChanges,repetitions = 1) {
  const touch = width === phoneWidth;
  const context = await browser.newContext({viewport:{width,height:600},isMobile:touch,hasTouch:touch});
  try { return (await auditRoute(await context.newPage(),{baseURL,route,routes,expectedChanges,touch,ux:true,observationMs:100,repetitions})).findings; }
  finally { await context.close(); }
}

for (const name of Object.keys(faults)) test(name,async () => {
  const {check,selector,routes:[bad,good]} = faults[name];
  assert.ok((await findings(bad)).some(finding => finding.check === check && finding.selector === selector),`${check} is missing`);
  assert.deepEqual(await findings(good),[]);
});
for (const name of Object.keys(clean)) test(name,async () => assert.deepEqual(await findings(clean[name],phoneWidth),[]));

test('a link that stands alone still needs a full-size target',async () => {
  const alone = await findings('/alone',phoneWidth);
  assert.deepEqual([...new Set(alone.map(finding => finding.check))],['target']);
});
test('the keyboard check looks at a control once the page has stopped scrolling to it',async () => {
  const page = await browser.newPage({viewport:{width:640,height:400}});
  const result = {findings:[]};
  try {
    await auditKeyboard(page,{baseURL,route:'/smooth',result});
    assert.deepEqual(result.findings,[]);
    assert.deepEqual(result.keyboard.stops,['#first','#last']);
  } finally { await page.close(); }
});

test('the keyboard check accepts a file input under its own label and a link that wraps',async () => {
  const page = await browser.newPage({viewport:{width:320,height:600}});
  try {
    const result = {findings:[],resets:[],excluded:[],controls:0};
    await auditKeyboard(page,{baseURL,route:'/keyboard',ux:true,result});
    assert.deepEqual(result.findings,[]);
    assert.equal(result.keyboard.stops.length,3);
  } finally { await page.close(); }
});

test('a link to another site is pressed without loading that site',async () => {
  let visits = 0;
  const other = createServer((request,response) => { visits++; response.setHeader('content-type','text/html'); response.end(wrap('<p id="theirs" style="width:40px;overflow:hidden;white-space:nowrap">Their clipped text</p>')); });
  await new Promise(resolve => other.listen(0,'127.0.0.1',resolve));
  try {
    const size = 'style="display:inline-block;width:80px;height:44px"';
    pages.set('/leaves',wrap(`<a id="same" ${size} href="http://127.0.0.1:${other.address().port}/">Same</a> <a id="tab" ${size} target="_blank" href="http://127.0.0.1:${other.address().port}/">Tab</a>`));
    assert.deepEqual(await findings('/leaves'),[]);
    assert.equal(visits,0);
  } finally { await new Promise(resolve => other.close(resolve)); }
});
test('a page with its own test is not checked again through a link',async () => {
  const [bad] = faults['an empty line that keeps its height'].routes;
  pages.set('/links',wrap(`<a style="display:inline-block;width:80px;height:44px" href="${bad}">Page</a>`));
  assert.deepEqual(await findings('/links',640,['/links',bad]),[]);
  assert.ok((await findings('/links',640,['/links'])).some(finding => finding.check === 'blank-space'),'A page without its own test is still checked');
  pages.set('/filtered',wrap(`<a style="display:inline-block;width:80px;height:44px" href="${bad}?only=new">Page</a>`));
  pages.set(`${bad}?only=new`,pages.get(bad));
  assert.ok((await findings('/filtered',640,['/filtered',bad])).some(finding => finding.check === 'blank-space'),'A page with a query is not the page that has its own test');
});

test('a disclosure that moves what stands above it still fails',async () => {
  pages.set('/upwards',wrap(disclosure('<script>more.ontoggle=()=>{above.style.marginLeft="20px"}</script>')));
  const shifted = (await findings('/upwards')).filter(finding => finding.check === 'shift');
  assert.deepEqual([...new Set(shifted.map(finding => finding.selector))],['#above']);
});
test('white text on a white page still fails beside a picture',async () => {
  pages.set('/pale',wrap('<div style="position:relative;height:200px"><canvas style="position:absolute;left:0;top:80px;width:50px;height:50px"></canvas><p style="color:#eee">Pale words</p></div>'));
  assert.ok((await findings('/pale')).some(finding => finding.check === 'contrast'));
});
test('a panel over a picture and a picture nobody sees do not hide pale text',async () => {
  const picture = style => `<canvas style="position:absolute;inset:0;width:100%;height:100%;${style}"></canvas>`;
  pages.set('/panel',wrap(`<div style="position:relative;isolation:isolate;height:200px">${picture('z-index:-1')}<div style="background:#fff"><p style="color:#eee">Pale words</p></div></div>`));
  pages.set('/unseen',wrap(`<div style="position:relative;height:200px">${picture('visibility:hidden')}<p style="color:#eee">Pale words</p></div>`));
  for (const route of ['/panel','/unseen']) assert.ok((await findings(route)).some(finding => finding.check === 'contrast'),route);
});
test('a link below a paragraph is not in its sentence',async () => {
  pages.set('/below',wrap('<article><p>Updated <time>today</time></p><a href="#read">Read</a></article>'));
  assert.deepEqual([...new Set((await findings('/below',phoneWidth)).map(finding => finding.check))],['target']);
});
test('a line only a screen reader gets does not hide a single last word',async () => {
  pages.set('/spoken',wrap(`<p style="width:36ch">Three short words that then end alone.<span style="${hiddenText}"> Opens in a new tab</span></p>`));
  assert.ok((await findings('/spoken')).some(finding => finding.message === 'Last line contains a single orphan word'));
});
test('closing an open disclosure hides what is in it',async () => {
  pages.set('/closes',wrap(disclosure('').replace('<details','<details open')));
  assert.deepEqual(await findings('/closes'),[]);
});
test('a page is inspected again when only a field has changed',async () => {
  pages.set('/field',wrap('<input id="name" aria-label="Name" placeholder=" " style="height:44px"><p id="hint">Your full name, please</p>','#name:focus:placeholder-shown + #hint{width:40px;overflow:hidden;white-space:nowrap}'));
  assert.ok((await findings('/field',640,undefined,['#hint'],2)).some(finding => finding.check === 'text' && finding.selector === '#hint'));
});
test('a message that changes by itself is not blamed on a control',async () => {
  pages.set('/message',wrap(`<button style="width:80px;height:44px;padding:0;border:0">Go</button><p id="note">Loading</p><script>setInterval(()=>note.style.paddingBottom=note.style.paddingBottom?'':'20px',40)</script>`));
  assert.ok((await findings('/message')).some(finding => finding.check === 'shift' && finding.selector === '#note'));
  assert.deepEqual(await findings('/message',640,undefined,['#note']),[]);
});
test('focus goes card by card, and going back up inside one column fails',async () => {
  const control = id => `<button id="${id}" style="display:block;width:80px;height:44px;margin:8px">${id}</button>`;
  pages.set('/cards',wrap(`<div style="display:grid;grid-template-columns:1fr 1fr">${['a','b'].map(name => `<div>${control(`${name}1`)}${control(`${name}2`)}</div>`).join('')}</div>`));
  pages.set('/backwards',wrap(`<div style="display:flex;flex-direction:column-reverse">${control('lower')}${control('upper')}</div>`));
  const order = async route => {
    const page = await browser.newPage({viewport:{width:640,height:600}});
    try {
      const result = {findings:[],resets:[],excluded:[],controls:0};
      await auditKeyboard(page,{baseURL,route,ux:true,result});
      return result.findings.filter(finding => finding.check === 'focus-order').map(finding => finding.selector);
    } finally { await page.close(); }
  };
  assert.deepEqual(await order('/cards'),[]);
  pages.set('/cards-rtl',pages.get('/cards').replace('<div ','<div dir="rtl" '));
  assert.deepEqual(await order('/cards-rtl'),[]);
  assert.deepEqual(await order('/backwards'),['#upper']);
});

test('a control is found again after a link before it gets its address',async () => {
  pages.set('/late',wrap('<a id="download" hidden></a><button style="width:80px;height:44px;padding:0;border:0" onclick="download.href=\'#file\'">Render</button><a style="display:inline-block;width:80px;height:44px" href="#end">End</a><script>if(sessionStorage.seen)download.href="#file";sessionStorage.seen=1</script>'));
  assert.deepEqual(await findings('/late'),[]);
});

test('short values beside each other below their row title are no wide columns',async () => {
  const row = name => `<tr><td>${name}</td><td>Yes</td><td>No</td></tr>`;
  const table = style => wrap(`<table style="width:600px">${row('Sodium')}${row('Lithium')}</table>`,`td{padding:0}${style}`);
  pages.set('/wrapped-row',table('table,tbody{display:block}tr{display:grid;grid-template-columns:1fr 1fr}td:first-child{grid-column:1/-1}'));
  pages.set('/wide-columns',table('table{table-layout:fixed}'));
  pages.set('/empty-corner',wrap('<table style="display:block;width:600px"><tbody style="display:block">'+['','Lithium'].map(name => `<tr style="display:grid;grid-template-columns:repeat(3,1fr);align-items:center"><td>${name}</td><td>Yes</td><td>No</td></tr>`).join('')+'</tbody></table>','td{padding:0}'));
  assert.deepEqual(await findings('/wrapped-row'),[]);
  for (const route of ['/wide-columns','/empty-corner']) assert.ok((await findings(route)).some(finding => finding.message === 'Column gives most of its width to empty space'),route);
});

test('one browser context audits two sites in turn',async () => {
  const size = 'style="display:inline-block;width:80px;height:44px"';
  const site = createServer((request,response) => { response.setHeader('content-type','text/html'); response.end(wrap(`<a ${size} href="#here">Here</a>`)); });
  await new Promise(resolve => site.listen(0,'127.0.0.1',resolve));
  const context = await browser.newContext({viewport:{width:640,height:600}});
  try {
    const page = await context.newPage();
    pages.set('/first',wrap(`<a ${size} href="#here">Here</a>`));
    for (const url of [baseURL,`http://127.0.0.1:${site.address().port}`]) assert.equal((await auditRoute(page,{baseURL:url,route:'/first',observationMs:100,repetitions:1})).controls,1);
  } finally { await context.close(); await new Promise(resolve => site.close(resolve)); }
});

test('a link that opens a tab leaves no tab open over the page',async () => {
  pages.set('/tab',wrap('<a target="_blank" style="display:inline-block;width:80px;height:44px" href="https://example.invalid/">Out</a>'));
  const page = await browser.newPage({viewport:{width:640,height:600}});
  const session = await browser.newBrowserCDPSession();
  const openTabs = async () => (await session.send('Target.getTargets')).targetInfos.filter(target => target.type === 'page').length;
  try {
    const before = await openTabs();
    assert.deepEqual((await auditRoute(page,{baseURL,route:'/tab',observationMs:100,repetitions:2})).findings,[]);
    assert.equal(await openTabs(),before);
    assert.equal(await page.locator('a').getAttribute('target'),'_blank');
  } finally { await page.close(); await session.detach(); }
});

test('pressing links that open tabs does not stall the next control',async () => {
  const link = '<a target="_blank" style="display:inline-block;width:80px;height:44px" href="https://example.invalid/">Out</a>';
  pages.set('/tabs',wrap(link.repeat(8)));
  const started = performance.now();
  assert.deepEqual(await findings('/tabs'),[]);
  const perLinkMs = 2_000;
  assert.ok(performance.now()-started < 8*perLinkMs,`${Math.round(performance.now()-started)}ms for 8 links`);
});

test('a movement is allowed only for the controls that name it',async () => {
  const button = id => `<button id="${id}" style="width:80px;height:44px;padding:0;border:0" onclick="rows.style.height='60px'">${id}</button>`;
  pages.set('/rows',wrap(`${button('adds')} ${button('other')}<div id="rows" style="height:20px"></div><p id="below">Below</p>`));
  const shifted = (await findings('/rows',640,undefined,[{controls:'#adds',changes:['#rows','#below']}])).filter(finding => finding.check === 'shift');
  assert.deepEqual(shifted.map(finding => `${finding.interactionSelector} ${finding.selector}`).sort(),['#other #below','#other #rows']);
});

test('a finding quotes its element and a shift gives both sizes', async () => {
  const orphan = (await findings('/orphan')).find(finding => finding.check === 'text');
  assert.equal(orphan.text,'Three short words that then end alone.');
  const shift = (await findings('/grows')).find(finding => finding.check === 'shift');
  assert.match(shift.message,/80x44px to 60x44px/);
});
