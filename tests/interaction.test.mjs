import './fonts.mjs';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {auditRoute, defaultMatrix, defineUiChecks, network3G, sessionWindowShift} from '../index.mjs';
import {auditLoad} from '../load.mjs';
import {auditKeyboard} from '../keyboard.mjs';
import {defaults} from '../audit.mjs';
import {loadPages, touchPages, keyboardPages, page as wrap, slowImage, slowImageDelayMs} from './interaction-fixtures.mjs';

const suites = {load: loadPages, touch: touchPages, kb: keyboardPages};
const loadSettleMs = 800;
const loadScrollStepMs = 50;
const minimumThrottledLoadMs = 1500;
const phone = defaultMatrix.find(geometry => geometry.touch);
const desktop = defaultMatrix[0];
let browser, server, baseURL;
before(async () => {
  server = createServer((request, response) => {
    if (request.url === '/slow.svg') {
      setTimeout(() => { response.setHeader('content-type', 'image/svg+xml'); response.end(slowImage); }, slowImageDelayMs);
      return;
    }
    if (request.url === '/reset.js') { request.socket.destroy(); return; }
    if (request.url === '/skip-link') {
      response.setHeader('content-type', 'text/html');
      response.end(wrap('<a href="#main" style="position:fixed;top:0.5rem;left:0.5rem;transform:translateY(-150%)">Skip to content</a><main id="main"><button style="width:80px;height:44px">Go</button></main>'));
      return;
    }
    if (request.url === '/scrolled') {
      response.setHeader('content-type', 'text/html');
      response.end(wrap('<a href="#top" style="position:fixed;top:0.5rem;left:0.5rem;transform:translateY(-150%)">Skip</a><button id="top" style="width:80px;height:44px">Top</button><button id="sticky" style="position:sticky;left:0;width:80px;height:44px">Sticky</button><div style="height:3000px">Spacer</div><button id="bottom" style="width:80px;height:44px">Bottom</button>'));
      return;
    }
    if (request.url === '/sr-only') {
      response.setHeader('content-type', 'text/html');
      response.end(wrap('<a href="#x" style="display:inline-block;padding:12px 16px">Home<span style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap"> (opens in new tab)</span></a>'));
      return;
    }
    if (request.url === '/tap') {
      response.setHeader('content-type', 'text/html');
      response.end(wrap('<button id="b" onpointerdown="this.dataset.pointer=event.pointerType" onclick="this.dataset.clicked=1" style="width:60px;height:44px">Tap</button>'));
      return;
    }
    const [, suite, name, variant] = request.url.split('/');
    const contract = suites[suite]?.[name];
    if (!contract) { response.writeHead(404); response.end('Not found'); return; }
    response.setHeader('content-type', 'text/html');
    response.end(wrap(contract.render(variant === 'bad')));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH});
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

async function withPage(geometry, run) {
  const context = await browser.newContext({
    viewport: {width: geometry.width, height: geometry.height}, deviceScaleFactor: geometry.deviceScaleFactor,
    ...(geometry.touch ? {hasTouch: true, isMobile: true} : {}),
  });
  context.setDefaultTimeout(5000);
  try { return await run(await context.newPage()); } finally { await context.close(); }
}

const audit = touch => ({...defaults, touch});
const loadOptions = {settleMs: loadSettleMs, scrollStepMs: loadScrollStepMs};

test('session window shift sums entries within one window', () => {
  const entry = (startTime, value) => ({startTime, value, hadRecentInput: false, sources: []});
  assert.equal(sessionWindowShift([entry(100, 0.04), entry(600, 0.04), entry(3000, 0.05)]).value.toFixed(2), '0.08');
  assert.equal(sessionWindowShift([entry(100, 0.04), entry(900, 0.04), entry(1700, 0.05)]).value.toFixed(2), '0.13');
  assert.equal(sessionWindowShift([entry(0, 0.06), entry(1000, 0.06)]).value.toFixed(2), '0.06');
  assert.equal(sessionWindowShift([entry(0, 0.03), entry(900, 0.03), entry(1800, 0.03), entry(2700, 0.03), entry(3600, 0.03), entry(4500, 0.03), entry(5000, 0.03)]).value.toFixed(2), '0.18');
  assert.equal(sessionWindowShift([entry(0, 0.2), entry(5500, 0.1)]).value.toFixed(1), '0.2');
});

for (const [name, contract] of Object.entries(loadPages)) {
  test(`load ${name}: bad fails and good passes on throttled 3G, mobile and desktop`, async () => {
    for (const geometry of [phone, desktop]) {
      for (const variant of ['bad', 'good']) {
        const result = await withPage(geometry, page => auditLoad(page, {baseURL, route: `/load/${name}/${variant}`, setup: contract.setup, load: loadOptions, audit: audit(!!geometry.touch)}, {findings: []}));
        assert.ok(result.loadMs >= minimumThrottledLoadMs, `${name} ${variant} loaded in ${result.loadMs} ms, so ${network3G.name} throttling did not apply`);
        if (variant === 'bad') assert.ok(result.findings.some(finding => contract.expected.test(finding.message)), `${name} bad at ${geometry.width}: ${JSON.stringify(result.layoutShift)}`);
        else assert.deepEqual(result.findings, [], `${name} good at ${geometry.width}`);
      }
    }
  });
}

for (const [name, contract] of Object.entries(touchPages)) {
  test(`touch ${name}: undersized targets fail only in a touch context`, async () => {
    for (const variant of contract.goodOnly ? ['good'] : ['bad', 'good']) {
      const touched = await withPage(phone, page => auditRoute(page, {baseURL, route: `/touch/${name}/${variant}`, observationMs: 50, repetitions: 1, touch: true}));
      if (variant === 'bad') assert.ok(touched.findings.some(finding => finding.check === 'touch'), JSON.stringify(touched));
      else assert.deepEqual(touched.findings, [], `${name} good`);
      const mouse = await withPage(desktop, page => auditRoute(page, {baseURL, route: `/touch/${name}/${variant}`, observationMs: 50, repetitions: 1}));
      assert.deepEqual(mouse.findings.filter(finding => finding.check === 'touch'), [], `${name} ${variant} on desktop`);
    }
  });
}

test('touch contexts activate controls with a tap', async () => {
  const pointers = await withPage(phone, async page => {
    await auditRoute(page, {baseURL, route: '/tap', observationMs: 50, repetitions: 1, touch: true});
    return page.locator('#b').evaluate(element => ({pointer: element.dataset.pointer, clicked: element.dataset.clicked}));
  });
  assert.deepEqual(pointers, {pointer: 'touch', clicked: '1'});
});

for (const [name, contract] of Object.entries(keyboardPages)) {
  test(`keyboard ${name}: bad fails and good passes`, async () => {
    for (const variant of contract.goodOnly ? ['good'] : ['bad', 'good']) {
      const result = {findings: [], resets: [], excluded: [], controls: 0};
      await withPage(desktop, page => auditKeyboard(page, {baseURL, route: `/kb/${name}/${variant}`, setup: contract.setup, keyboard: {activationMs: 100}, result}));
      if (variant === 'bad') assert.ok(result.findings.some(finding => contract.expected.test(finding.message)), `${name} bad: ${JSON.stringify(result.findings)}`);
      else assert.deepEqual(result.findings, [], `${name} good: ${JSON.stringify(result)}`);
    }
  });
}

test('load and keyboard checks reject a matrix without a zoom 1 geometry before registering tests', () => {
  const zoomed = [{width: 1280, height: 900, zoom: 2, deviceScaleFactor: 1}];
  assert.throws(() => defineUiChecks({baseURL, routes: ['/'], matrix: zoomed}), /zoom 1/);
});

test('a skip link positioned above the page is left to the keyboard pass', async () => {
  const result = await withPage(desktop, page => auditRoute(page, {baseURL, route: '/skip-link', observationMs: 50, repetitions: 1}));
  assert.deepEqual(result.findings, []);
  assert.equal(result.controls, 1);
  assert.equal(result.excluded.length, 1);
});

test('controls above the viewport after setup scrolls are still exercised', async () => {
  const setup = page => page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const result = await withPage(desktop, page => auditRoute(page, {baseURL, route: '/scrolled', setup, observationMs: 50, repetitions: 1}));
  assert.equal(result.controls, 3);
  assert.equal(result.excluded.length, 1);
  const explicit = await withPage(desktop, page => auditRoute(page, {baseURL, route: '/scrolled', setup, observationMs: 50, repetitions: 1, interactions: [{selector: '#sticky', action: 'click'}]}));
  assert.equal(explicit.controls, 3);
});

test('visually hidden text is not reported as clipped', async () => {
  const result = await withPage(desktop, page => auditRoute(page, {baseURL, route: '/sr-only', observationMs: 50, repetitions: 1}));
  assert.deepEqual(result.findings, []);
});
