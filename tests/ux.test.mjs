import './fonts.mjs';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {defaults, inspectPage} from '../audit.mjs';
import {auditPointer, auditRoute, auditUx} from '../index.mjs';
import {auditKeyboard} from '../keyboard.mjs';

let browser;
before(async () => { browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH}); });
after(async () => browser?.close());

test('ellipsis hides the brand tail from the icon but not from the clipping audit', async () => {
  const page = await browser.newPage();
  try {
    for (const dir of ['ltr','rtl']) for (const gap of [8,0]) {
      await page.setContent(`<div dir="${dir}" style="display:flex;gap:${gap}px;font:16px monospace">
        <div id="brand" style="width:80px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span>Very long website brand name</span></div>
        <svg id="icon" width="16" height="16"><rect width="16" height="16"/></svg></div>`);
      const findings = await page.evaluate(inspectPage,defaults);
      assert.ok(findings.some(f => f.check === 'text' && f.selector === '#brand'));
      assert.equal(findings.some(f => f.check === 'spacing' && f.selector === '#icon'),gap === 0,JSON.stringify({dir,gap,findings}));
    }
  } finally { await page.close(); }
});

const fixture = body => `<!doctype html><html lang="en"><body style="background:white;color:black">${body}</body></html>`;
const checks = result => [...new Set(result.findings.map(f => f.check))].sort();

test('bare links wrap only at URL separators, even across inline elements', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(fixture(`<style>p { width:16ch; font:16px monospace; overflow-wrap:anywhere }</style>
      <p><a id="domain" href="/">https://plugins.jetbrains.com/plugin/16210-architectury</a></p>
      <ul><li><a id="word" href="/">https://example.com/archi<span><br>tectury</span></a></li></ul>
      <a id="hyphen" href="/">https://example.com/short-<br>cut</a>
      <a id="valid" href="/">https://<br>example<br>.com/<br>short<br>-cut?<br>a=<br>b&amp;<br>c#<br>end</a>
      <a id="label" href="https://example.com">View<br>project</a>
      <p id="hash" style="overflow-wrap:break-word"><a href="/">https://<wbr>example<wbr>.com/<wbr>0123456789abcdef0123456789abcdef01234567</a></p>`));
    assert.ok(await page.locator('#hash').evaluate(p => p.scrollWidth <= p.clientWidth));
    const {findings} = await auditUx(page);
    assert.deepEqual(findings.filter(f => f.check === 'url-wrap').map(f => f.selector),['#domain','#word','#hyphen']);
  } finally { await page.close(); }
});

test('bare URL punctuation stays with the first and last characters', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(fixture(`
      <p>(<a id="open" href="/"><br>https://example.org/</a>)</p>
      <p>“<a id="quote" href="/"><br>https://example.org/</a>”</p>
      <p>(<a id="close" href="/">https://example.org/<br></a>).</p>
      <p><a id="comma" href="/">https://example.org/<br></a>, next</p>
      <p><a id="period" href="/">https://example.org/<br></a>.</p>
      <p>(<a id="good" href="/">https://<br>example.org/</a>).</p>
      <p>Text <a id="normal" href="/"><br>https://example.org/<br></a> continues</p>
    `));
    const {findings} = await auditUx(page);
    assert.deepEqual(findings.filter(f => f.check === 'url-wrap').map(f => f.selector),['#open','#quote','#close','#comma','#period']);
  } finally { await page.close(); }
});

test('commands, list markers and peer controls follow rendered rows', async () => {
  const page = await browser.newPage();
  try {
    for (const broken of [true,false]) {
      await page.setContent(fixture(`<style>
        pre,li { font:16px/24px monospace; width:18ch; overflow-wrap:anywhere; white-space:pre-wrap }
        ul { list-style:${broken ? 'none' : '"- " outside'} }
        #path { width:20ch }
        #food { width:22ch }
        #marker { line-height:normal }
        ${broken ? 'li::before { content:"- " }' : ''}
        .fields { display:grid; grid-template-columns:8ch 8ch; align-items:${broken ? 'start' : 'end'} }
        label,input { display:block; width:100% }
      </style>
      <pre id="flags"><code>install package ${broken ? '--restart' : '<span style="white-space:nowrap">--restart</span>'}</code></pre>
      <pre id="path"><code>https://github.com/${broken ? '' : '<wbr>'}owner/<wbr>Project<wbr>Name.git</code></pre>
      <ul><li id="file"><code>revenge/${broken ? 'manifest.js<br>on' : '<wbr>manifest.json'}</code></li>
      <li id="marker">${broken ? '<br>' : ''}<code>index.ts</code></li>
      <li id="food">3 tsp${broken ? '<br>' : ' '}instant coffee</li>
      <li id="long">more than one line of ordinary text</li></ul>
      <div class="fields"><label>Two lines here<input type="number"></label><label>One<input type="number" id="peer"></label></div>
      <div style="display:grid;grid-template-columns:1fr 1fr">
        <div><fieldset style="margin:0;padding:0;border:0"><label><input type="radio">First</label></fieldset></div>
        <div style="padding-top:${broken ? 24 : 0}px"><label><input type="checkbox" id="toggle">Second</label></div>
      </div>`));
      const {findings} = await auditUx(page);
      for (const [check,id] of [['code-wrap','flags'],['code-wrap','path'],['code-wrap','file'],['list-wrap','marker'],['list-wrap','food'],['list-wrap','long'],['field-row','peer'],['field-row','toggle']]) {
        assert.equal(findings.some(f => f.check === check && f.selector === `#${id}`),broken,JSON.stringify({check,id,findings}));
      }
    }
  } finally { await page.close(); }
});

test('UX checks distinguish broken and corrected rendered layouts', async () => {
  const page = await browser.newPage({reducedMotion:'reduce'});
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <article data-ui-component="panel" style="padding:8px ${bad ? 16 : 8}px 8px 8px;border:1px solid">
          <h2 style="margin:0 0 ${bad ? 24 : 9}px">Title</h2>
          <article style="border:${bad ? 1 : 0}px solid">Details</article>
        </article>
        <div role="toolbar" style="display:flex;gap:8px">
          <button style="height:44px;width:80px">Save</button>
          <button style="height:${bad ? 24 : 44}px;width:80px;text-align:${bad ? 'left' : 'center'}">Load</button>
          <button style="height:44px;width:80px;margin-left:${bad ? 8 : 0}px">Close</button>
        </div>
        <div data-ui-column><div>Top</div><div style="margin-left:${bad ? 4 : 0}px">Bottom</div></div>
        <div role="tooltip" style="position:fixed;top:0;right:${bad ? -16 : 0}px">Hint</div>
        <select style="width:${bad ? 50 : 300}px;height:44px"><option>A</option><option>Long option label</option></select>
      `));
      const result = await auditUx(page,{touch:true,componentSelector:'article'});
      assert.deepEqual(checks(result),bad ? ['centering','dropdown','edges','gap','insets','nested-frame','popup','row','target','title-gap','visible-insets'] : [],JSON.stringify(result.findings));
    }
  } finally { await page.close(); }
});

test('panels distinguish unequal axes from equal spacing and automatic centring', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(fixture(`
      <article id="uneven" style="margin:12px 16px;padding:8px 12px">First</article>
      <section id="even" data-ui-component="panel" style="margin:16px;padding:12px">Second</section>
      <div id="centred" data-ui-component="wrapper" style="width:50%;margin:16px auto">Third</div>
    `));
    const result = await auditUx(page);
    assert.deepEqual(result.findings.filter(f => f.check === 'axis-spacing').map(f => [f.selector,f.message]),[
      ['#uneven','Padding: 12px horizontal, 8px vertical'],
      ['#uneven','Margin: 16px horizontal, 12px vertical'],
    ]);
  } finally { await page.close(); }
});

test('rendered copy separates sentences and breaks drawer names between words', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <p>Observed <time>24 November 2026</time>.${bad ? '' : ' '}In-store prices differ.</p>
        <p>Use 1.5 kg. Visit example.org.</p>
        <nav><a style="display:block;font:16px monospace;width:19ch;overflow-wrap:anywhere">Conversation${bad ? '' : '<wbr>'}Exporter</a></nav>
        <dialog open><a style="display:block;font:16px monospace;width:19ch;overflow-wrap:anywhere">RevengeVencord${bad ? '' : '<wbr>'}PluginTemplate</a></dialog>
      `));
      const result = await auditUx(page);
      assert.deepEqual(result.findings.map(f => f.check).sort(),bad ? ['mid-word','mid-word','sentence-space'] : []);
    }
  } finally { await page.close(); }
});

test('visible frames, player copy, compound headings and control edges use painted geometry', async () => {
  const page = await browser.newPage({hasTouch:true});
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <style>
          .terminal-panel {position:relative;padding:16px}
          .terminal-panel::before {content:"";position:absolute;top:50%;left:50%;translate:-50% -50%;
            box-sizing:border-box;width:calc(100% - 8px);height:calc(100% - ${bad ? 24 : 8}px);border:1px solid}
          .player-copy {display:grid;justify-items:${bad ? 'start' : 'center'};align-content:start;
            padding:16px;height:${bad ? '180px' : 'auto'}}
          label {display:flex;align-items:center;width:fit-content;min-height:44px}
          input {margin:${bad ? '3px 3px 3px 4px' : '0'}}
          summary {min-height:44px;align-content:${bad ? 'start' : 'center'};padding-left:${bad ? 4 : 0}px}
        </style>
        <section class="terminal-panel"><div>Interactive pattern</div><button>Update status</button></section>
        <div class="player-copy"><h1 style="margin:0">Track</h1><button>Play latest track</button></div>
        <h1 style="font:16px monospace;width:13ch;overflow-wrap:anywhere">Conversation${bad ? '' : '<wbr>'}Exporter</h1>
        <pre>Command</pre><details><summary>Install by hand instead</summary></details>
        <div>Height</div><label><input type="checkbox">Resize handles</label>
      `));
      const result = await auditUx(page);
      assert.deepEqual(checks(result),bad ? ['card-center','card-height','control-center','control-edge','mid-word','visible-insets'] : [],JSON.stringify(result.findings));
      if (bad) assert.deepEqual(result.findings.filter(f => f.check === 'control-edge').map(f => f.selector),['summary','input']);
    }
  } finally { await page.close(); }
});

test('pair sheets drop only unchanged pixels and measurements and reject empty reviews', async () => {
  const {pairSheet} = await import('../index.mjs');
  const before = {pixels:Buffer.from([0,0,0,255]),measurements:{width:1,height:1,gap:12}};
  const same = {before,after:structuredClone(before)};
  same.after.pixels = Buffer.from(before.pixels);
  const paint = {before,after:{...before,pixels:Buffer.from([1,0,0,255])}};
  const gap = {before,after:{...before,measurements:{...before.measurements,gap:16}}};
  assert.throws(() => pairSheet([same]),/no changed pairs/i);
  assert.deepEqual(pairSheet([paint,same,gap]),{pairs:[paint,gap],dropped:1});
});

test('site titles must be visible, including in an open drawer', async () => {
  const page = await browser.newPage();
  try {
    for (const title of ['', ' ', '<span hidden>Recipes</span>', '<span style="opacity:0">Recipes</span>', 'Recipes']) {
      await page.setContent(fixture(`
        <header class="site-header is-collapsed">
          <a class="site-brand">${title}</a>
          <dialog class="site-drawer" open>${title && `<span class="drawer-title">${title}</span>`}</dialog>
        </header>`));
      const findings = (await auditUx(page)).findings.filter(f => f.check === 'site-title');
      assert.equal(findings.length,title === 'Recipes' ? 0 : 2,JSON.stringify({title,findings}));
    }
    await page.setContent(fixture(`
      <header class="site-header is-collapsed">
        <a class="site-brand" style="color:transparent">Recipes</a>
        <dialog class="site-drawer"></dialog>
      </header>`));
    assert.equal((await auditUx(page)).findings.filter(f => f.check === 'site-title').length,1);
  } finally { await page.close(); }
});

test('navbar links each contribute one vertical clearance to the horizontal gap', async () => {
  const page = await browser.newPage();
  try {
    for (const [top,bottom,gap,expected] of [
      [19,19,38,[]],
      [28,28,28,['navbar-gap']],
      [19,16,38,['navbar-gap']],
    ]) {
      await page.setContent(fixture(`
        <header class="site-header" data-site-header style="border-bottom:2px solid">
          <nav class="nav-links" style="display:flex;gap:${gap}px;padding-block:${top}px ${bottom}px">
            <a href="/">Home</a><a hidden href="/more">More</a><a href="/games">Games</a>
          </nav>
        </header>`));
      assert.deepEqual(checks(await auditUx(page)),expected);
    }
  } finally { await page.close(); }
});

test('grid height follows the tallest card across rows and single-column layouts', async () => {
  const page = await browser.newPage();
  try {
    for (const columns of ['1fr','1fr 1fr']) for (const rows of ['auto','1fr']) {
      await page.setContent(fixture(`
        <div style="display:grid;grid-template-columns:${columns};grid-auto-rows:${rows}">
          <article class="game-card"><div>Short</div></article>
          <article class="game-card"><div>Short</div></article>
          <article class="game-card"><div>Tall<br>card</div></article>
        </div>`));
      assert.deepEqual(checks(await auditUx(page)),rows === 'auto' ? ['card-height'] : []);
    }
  } finally { await page.close(); }
});

test('calculator controls and summaries can use different row heights', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(fixture(`
      <div class="calculator-grid" style="display:grid">
        <div class="control-card batch-card"><label>Batches <input type="number"></label></div>
        <div class="control-card option-list"><div>Milk<br>Coffee<br>Sugar</div></div>
        <div class="stat-card"><div>Total</div></div>
        <div class="stat-card"><div>Cost<br>per serving</div></div>
      </div>`));
    assert.deepEqual(checks(await auditUx(page)),[]);
  } finally { await page.close(); }
});

test('card grids stretch peers, keep their content at the top and use one gap', async () => {
  const page = await browser.newPage();
  try {
    for (const [style,expected] of [
      ['',[]],
      ['align-items:start',['card-height']],
      ['row-gap:24px',['card-gap']],
      ['column-gap:normal',['card-gap']],
    ]) {
      await page.setContent(fixture(`
        <style>.note-card {padding:12px;border:1px solid}</style>
        <div style="display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:12px;${style}">
          <article class="note-card"><div>Short</div></article>
          <article class="note-card"><div>Longer<br>description</div></article>
          <article class="note-card"><div>Last</div></article>
        </div>
      `));
      const result = await auditUx(page);
      assert.deepEqual(checks(result),expected,JSON.stringify(result.findings));
    }
    await page.setContent(fixture(`
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <article class="card" style="display:grid;align-content:center"><div>Short</div></article>
        <article class="card"><div>Longer<br>description</div></article>
        <article class="card" data-ui-center="row" style="min-height:120px"><div>Last</div></article>
      </div>
    `));
    assert.deepEqual(checks(await auditUx(page)),['card-height','card-top']);
    await page.setContent(fixture(`
      <div style="display:grid;grid-template-columns:1fr 1fr">
        <article class="note-card" style="padding:12px"><div>Apple</div></article>
        <article class="note-card" style="padding:16px"><div>Banana</div></article>
        <article class="note-card" style="min-height:120px"><div>Pear</div></article>
      </div>
    `));
    assert.deepEqual(checks(await auditUx(page)),['card-height','card-insets','role-style']);
  } finally { await page.close(); }
});

test('a tight card still exposes a stretched row and case boundaries may fall at line ends', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <div style="display:grid;grid-template-columns:1fr 1fr;align-items:${bad ? 'stretch' : 'start'}">
          <section class="card" style="border:1px solid;padding:12px"><div>Short</div></section>
          <div style="height:180px">Tall neighbour</div>
        </div>
        <h1 style="font:16px monospace;width:12ch;word-break:break-all">ConversationExporter</h1>
      `));
      assert.deepEqual(checks(await auditUx(page)),bad ? ['card-center','card-height','visible-insets'] : []);
    }
  } finally { await page.close(); }
});

test('case segments stay intact after a break opportunity', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`<h1 style="font:16px monospace;width:${bad ? 8 : 13}ch;overflow-wrap:anywhere">Conversation<wbr>Exporter</h1>`));
      assert.deepEqual(checks(await auditUx(page)),bad ? ['mid-word'] : []);
    }
  } finally { await page.close(); }
});

test('centred short cards fit their content and legend titles sit on the frame', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <div style="display:grid;grid-template-columns:1fr 1fr;align-items:${bad ? 'stretch' : 'start'}">
          <div class="card" style="display:grid;place-content:center"><button>Play</button></div>
          <div style="height:180px">Art</div>
        </div>
        <div data-ui-center style="font:16px/18px monospace;width:10ch">0123456789 123</div>
        <fieldset style="margin:0;padding:12px;border:1px solid"><legend>Options</legend><div>Details</div></fieldset>
      `));
      const result = await auditUx(page);
      assert.deepEqual(checks(result),bad ? ['card-height'] : [],JSON.stringify(result.findings));
    }
  } finally { await page.close(); }
});

test('disclosure marker and focus frame align independently of summary padding', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <style>
          summary {position:relative;display:flex;align-items:center;height:44px}
          summary:focus::after {content:"";position:absolute;inset:0;top:${bad ? 8 : 0}px;outline:2px solid}
        </style>
        <pre>Command</pre><details><summary><svg aria-hidden="true" width="12" height="12" style="margin-left:${bad ? 6 : 0}px"><path d="M0 0L12 6L0 12Z"/></svg>Install</summary></details>
      `));
      await page.locator('summary').focus();
      assert.deepEqual(checks(await auditUx(page)),bad ? ['control-edge','focus-center'] : []);
    }
  } finally { await page.close(); }
});

test('language, names, contrast, motion and copy use visible content', async () => {
  const page = await browser.newPage({reducedMotion:'reduce'});
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <h1>Reports</h1><p>${bad ? 'Reports' : 'June'}</p>
        <small>${bad ? 'Work in progress' : 'May'}</small>
        <div style="color:${bad ? '#aaa' : '#222'};transition:${bad ? 'all 300ms, width 0.1s' : 'opacity 120ms'}">Value</div>
        <svg role="img" ${bad ? '' : 'aria-label="Sales"'} width="30" height="30"><rect width="30" height="30" fill="${bad ? '#aaa' : '#222'}"/></svg>
        <div style="background-image:linear-gradient(white,black)">Unknown background</div>
        <div data-ui-check-ignore><p>Preview</p><div role="img"></div></div>
        <div hidden><small>Preview</small></div>
        ${bad ? '<sup><a href="#n">1</a></sup>' : ''}
      `).replace('lang="en"',bad ? '' : 'lang="en"'));
      const result = await auditUx(page);
      assert.deepEqual(checks(result),bad ? ['contrast','duplicate','duration','footnote','graphic','language','layout-transition','meta','reduced-motion'] : [],JSON.stringify(result.findings));
      assert.equal(result.findings.filter(f => f.check === 'contrast').length,bad ? 2 : 0);
      assert.equal(result.excluded.length,1);
    }
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.setContent(fixture('<div style="transition:transform 150ms">Move</div>'));
    assert.deepEqual(checks(await auditUx(page)),[]);
  } finally { await page.close(); }
});

test('table and chart comparisons survive filtering and cross-page role changes', async () => {
  const page = await browser.newPage();
  try {
    const chart = bad => fixture(`
      <article data-ui-component="card" style="border-radius:${bad ? 8 : 0}px">Chart</article>
      <div data-ui-plot style="height:30px"><div data-ui-bar style="width:${bad ? 5 : 100}px"><span data-ui-value>125</span></div></div>
      <div data-ui-legend="sales" style="margin-top:${bad ? -10 : 0}px">
        ${(bad ? ['b','a'] : ['a','b','c']).map(key => `<i data-ui-category="${key}" style="background:${bad ? 'red' : 'yellow'}">${key}</i>`).join('')}
      </div>
      <table><tbody><tr><td style="position:sticky;left:0;border-right:${bad ? 0 : 1}px solid">0</td><td>${bad ? '0' : '1'}</td></tr></tbody>
      <tfoot><tr><td style="font-weight:${bad ? 'normal' : 'bold'}">Total</td></tr></tfoot></table>`);
    await page.setContent(chart(false));
    const reference = await auditUx(page);
    assert.deepEqual(reference.findings,[]);
    await page.setContent(chart(true));
    const result = await auditUx(page,{reference});
    assert.deepEqual(checks(result),['bar-label','category','legend-order','legend-overlap','role-style','sticky','total','zeros'],JSON.stringify(result.findings));
    await page.setContent(chart(false).replace(/<i data-ui-category="b".*?<\/i>/,''));
    assert.deepEqual(checks(await auditUx(page,{reference})),[]);
  } finally { await page.close(); }
});

test('select labels, content, feedback and table details respect their declared roles', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`
        <label style="display:${bad ? 'inline' : 'block'}" for="year">Year</label>
        <select id="year" style="width:100px;text-align:left"><option>2026</option></select>
        <select style="width:100px;text-align:${bad ? 'right' : 'left'}"><option>2025</option></select>
        <main data-ui-content="600" style="width:${bad ? 700 : 600}px;margin:${bad ? '0' : 'auto'}">
          <div data-ui-empty>${bad ? '' : 'No results'}</div>
          <p data-ui-motion="move" style="transition:opacity 120ms ${bad ? 'linear' : 'ease-in-out'}">Moving</p>
          <p data-ui-motion="hover" style="transition:color ${bad ? 200 : 120}ms;color:rgba(0,0,0,${bad ? 0.2 : 0.9})">Feedback</p>
          <div data-ui-legend="names" style="width:${bad ? 10 : 300}px;overflow:hidden">Legend</div>
        </main>
        <table><tr><td style="position:sticky;left:0;border-right:1px solid;width:100px">
          <span aria-expanded="true" style="position:relative;top:${bad ? 10 : 0}px">+</span> Values
        </td><td style="position:relative;left:${bad ? -20 : 0}px">12</td></tr></table>`));
      const result = await auditUx(page);
      assert.deepEqual(checks(result),bad ? ['content-center','content-width','contrast','dropdown-style','easing','empty','feedback-duration','legend-clip','row-toggle','select-label','sticky-overlap'] : [],JSON.stringify(result.findings));
    }
  } finally { await page.close(); }
});

test('a marked label and value sit at least three word spaces apart', async () => {
  const page = await browser.newPage();
  const pairFindings = async (body, options) => {
    await page.setContent(fixture(`<div style="font:16px monospace">${body}</div>`));
    return (await auditUx(page,options)).findings.filter(f => f.check === 'pair-gap').map(f => f.selector);
  };
  try {
    assert.deepEqual(await pairFindings('<p id="phrase" data-ui-pair>Water Creatures: <b>0</b></p>'),['#phrase']);
    assert.deepEqual(await pairFindings('<p>Water Creatures: <b>0</b></p>'),[]);
    for (const dir of ['ltr','rtl']) for (const gap of [6,40]) {
      const row = `<div id="row" dir="${dir}" data-ui-pair style="display:flex;gap:${gap}px"><span>Animals: </span><span>70</span></div>`;
      assert.deepEqual(await pairFindings(row),gap === 6 ? ['#row'] : [],JSON.stringify({dir,gap}));
      assert.deepEqual(await pairFindings(row,{pairGapSpaces:0}),[]);
    }
    assert.deepEqual(await pairFindings('<div data-ui-pair style="display:flex;justify-content:space-between;width:200px"><span>Animals</span><span>70</span></div>'),[]);
    assert.deepEqual(await pairFindings('<div data-ui-pair><div>Animals</div><div>70</div></div>'),[]);
    assert.deepEqual(await pairFindings('<div data-ui-pair style="display:flex;gap:32px;width:160px"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Underground water creatures</span><span>70</span></div>'),[]);
    assert.deepEqual(await pairFindings('<p id="lone" data-ui-pair>Animals</p>'),['#lone']);
  } finally { await page.close(); }
});

test('short final rows and inline children do not imply uneven spacing', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(fixture(`<article style="padding:8px"><span>Note</span></article>
      <main data-ui-grid style="display:grid;grid-template-columns:1fr 1fr"><div>A</div><div>B</div><div>C</div></main>
      <button style="width:32px;height:32px">X</button>`));
    assert.deepEqual(checks(await auditUx(page,{touch:true,uxTargetMinimum:32})),[]);
    assert.deepEqual(checks(await auditUx(page,{touch:true})),['target']);
  } finally { await page.close(); }
});

test('a destination does not inherit missing measurements from its source', async () => {
  const page = await browser.newPage();
  try {
    const baseURL = 'http://localhost/';
    await page.route('http://localhost/**',route => route.fulfill({contentType:'text/html',body:fixture(
      route.request().url() === baseURL ? '<button data-ui-measure="source" onclick="location.href=\'/next\'">Next</button>' : '<p>Destination</p>'
    )}));
    const result = await auditRoute(page,{baseURL,route:'/',ux:true,repetitions:1});
    assert.equal(new URL(page.url()).pathname,'/next');
    assert.ok(!checks(result).includes('vanished'));
  } finally { await page.close(); }
});

test('neighbouring widths reveal vanished content, jumps and uneven grid rows', async () => {
  const page = await browser.newPage({viewport:{width:321,height:640}});
  try {
    await page.setContent(fixture(`<style>
      main{display:grid;grid-template-columns:2fr 1fr}
      @media(max-width:320px){main{grid-template-columns:1fr 1fr;font-size:24px}#last{display:none}}
    </style><main data-ui-grid="2:1" data-ui-measure="columns">
      <div>A</div><div>B</div><div>C</div><div id="last" data-ui-measure="last">D</div>
      <div style="grid-column:1">E</div><div>F</div>
    </main>`));
    const reference = await auditUx(page);
    assert.deepEqual(reference.findings,[]);
    await page.setViewportSize({width:320,height:640});
    const result = await auditUx(page,{reference});
    assert.deepEqual(checks(result),['jump','ratio','vanished','wrap'],JSON.stringify(result));
  } finally { await page.close(); }
});

test('pointer samples distinguish stable feedback from movement and missing pressed styles', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.setContent(fixture(`<style>
        button{appearance:none;border:0;width:100px;height:44px;outline:none;background:white;color:black}
        button:hover{background:blue;transform:translateX(${bad ? 8 : 0}px)}
        button:active{background:${bad ? 'blue' : 'red'}}
      </style><button onclick="this.textContent++">0</button>`));
      const result = await auditPointer(page,'button',{settleMs:0});
      assert.deepEqual(checks(result),bad ? ['hover-shift','pressed'] : [],JSON.stringify(result));
      assert.equal(await page.locator('button').innerText(),'2');
    }
  } finally { await page.close(); }
});
const baseURL = 'http://fixture.invalid/';
test('route UX compares shared roles but keeps width measurements local', async () => {
  const page = await browser.newPage({viewport:{width:320,height:640}});
  try {
    await page.route(`${baseURL}**`,route => route.fulfill({contentType:'text/html',body:fixture(
      route.request().url() === baseURL ? '<article data-ui-component="card" data-ui-measure="home">Home</article>' :
        '<style>article{padding:12px}@media(min-width:321px){article{font-size:24px}}</style><article data-ui-component="card" data-ui-measure="details">Details</article>'
    )}));
    const result = await auditRoute(page,{baseURL,route:'/details',routes:['/','/details'],ux:true});
    assert.deepEqual(checks(result),['jump','role-style']);
    assert.equal(page.viewportSize().width,320);
  } finally { await page.close(); }
});

test('route UX opt-in inspects popups after an interaction', async () => {
  const page = await browser.newPage();
  try {
    await page.route(baseURL,route => route.fulfill({contentType:'text/html',body:fixture(`<button onclick="document.querySelector('aside').hidden=false">Open</button><aside role="tooltip" hidden style="position:fixed;top:-10px">Help</aside>`)}));
    for (const ux of [false,true]) {
      const result = await auditRoute(page,{baseURL,route:'/',ux,repetitions:1,observationMs:0});
      assert.deepEqual(checks(result),ux ? ['popup'] : []);
    }
  } finally { await page.close(); }
});

test('keyboard UX tracks reading order, tooltip visibility, arrow navigation and Escape focus', async () => {
  const page = await browser.newPage();
  try {
    for (const bad of [true,false]) {
      await page.route(baseURL,route => route.fulfill({contentType:'text/html',body:fixture(`
        <style>body{display:flex} :focus-visible{outline:3px solid blue}</style>
        <button id="first" style="order:${bad ? 1 : 0}" aria-describedby="tip">Help</button>
        <button id="openMenu" aria-haspopup="menu" aria-expanded="false">Menu</button>
        <div role="tooltip" id="tip" ${bad ? 'hidden' : ''}>More help</div>
        <div role="menu" id="list" hidden><span role="menuitem" tabindex="-1" id="one">One</span><span role="menuitem" tabindex="-1" id="two">Two</span></div>
        <script>
          openMenu.onclick = () => { list.hidden=false; openMenu.ariaExpanded='true'; one.focus(); };
          document.onkeydown = event => {
            if (event.key === 'ArrowDown' && ${!bad}) two.focus();
            if (event.key === 'Escape') { list.hidden=true; openMenu.ariaExpanded='false'; ${bad ? 'first' : 'openMenu'}.focus(); }
          };
        </script>`)}));
      const result = {findings:[]};
      await auditKeyboard(page,{baseURL,route:'/',ux:true,keyboard:{activationMs:0},result});
      assert.deepEqual(checks(result),bad ? ['focus-order','menu','menu-focus','tooltip'] : [],JSON.stringify(result));
      await page.unroute(baseURL);
    }
  } finally { await page.close(); }
});
