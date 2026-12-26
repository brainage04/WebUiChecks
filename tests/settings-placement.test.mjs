import './fonts.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {expectNoSettingsControls,findSettingsControls} from '../index.mjs';

let browser,server,baseURL;
const pages = {
  '/bad': `<!doctype html><main>
    <button aria-label="Settings">⚙️</button>
    <label for="shared-directory">Shared directory</label><input id="shared-directory" placeholder="/srv/shared">
    <button>Use directory</button>
    <label><input id="rescore" type="checkbox">Rescore on save</label>
    <input id="search" placeholder="Search documents">
  </main>`,
  '/good': `<!doctype html><main>
    <button aria-label="Settings">⚙️</button>
    <input id="search" placeholder="Search recipes">
    <select aria-label="Filter by difficulty"><option>Easy</option></select>
    <button>Start baking</button>
    <label><input id="alarm" type="checkbox">Turn alarm off</label>
  </main>`,
  '/identifiers': `<!doctype html><main>
    <input aria-label="Location" data-testid="sharedDirectory">
    <input aria-label="Address" data-testid="serverUrl">
  </main>`,
  '/content': `<!doctype html><main>
    <input type="search" aria-label="Search documents" value="server settings directory">
    <label>Message<textarea>Please put the folder beside the account directory.</textarea></label>
    <label>
      Message
      <textarea></textarea>
      <span hidden>Server unavailable</span>
    </label>
    <input aria-label="Observer count" data-testid="observerCount">
    <button>Accountant report</button>
  </main>`,
  '/entries': `<!doctype html><main>
    <input type="button" value="Settings">
    <span id="action">Open</span><span id="destination">Settings</span>
    <button aria-labelledby="action destination">⚙</button>
  </main>`,
  '/below-fold': `<!doctype html><main>
    <div style="height:200vh">Document content</div>
    <input aria-label="Shared directory">
  </main>`,
  '/delayed': `<!doctype html><main>Loading</main><script>
    fetch('/settings-response').then(response => response.text()).then(html => {
      document.querySelector('main').innerHTML = html;
      document.querySelector('main').dataset.ready = 'true';
    });
  </script>`,
  '/ready': '<!doctype html><main data-ready="true">Ready</main>',
};
before(async () => {
  server = createServer((request,response) => {
    response.setHeader('content-type','text/html');
    response.end(pages[request.url] ?? 'not found');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

test('settings controls on a main page fail by label while its settings entry and search pass', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/bad`);
    const ready = page.locator('main');
    const findings = await findSettingsControls(page);
    assert.deepEqual(findings.map(finding => finding.reason),[
      'configuration term "directory"',
      'configuration term "directory"',
      'persistent toggle control',
    ]);
    assert.equal(findings[0].selector,'#shared-directory');
    assert.ok(findings[1].selector.endsWith('main>button:nth-of-type(2)'),findings[1].selector);
    assert.equal(findings[2].selector,'#rescore');
    await assert.rejects(
      expectNoSettingsControls(page,{ready}),
      error => error.message.includes('#shared-directory') && error.message.includes('persistent toggle control') && !error.message.includes('#search'),
    );
  } finally { await page.close(); }
});

test('operational controls pass, and an operational toggle needs an explicit exception', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/good`);
    assert.deepEqual((await findSettingsControls(page)).map(finding => finding.label),['Turn alarm off']);
    await expectNoSettingsControls(page,{ready:page.locator('main'),allowLabels:['^turn alarm off$']});
    await expectNoSettingsControls(page,{ready:page.locator('main'),allow:['#alarm']});
  } finally { await page.close(); }
});

test('camelCase identifiers identify settings without matching unrelated words', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/identifiers`);
    assert.deepEqual((await findSettingsControls(page)).map(finding => finding.testId),['sharedDirectory','serverUrl']);
  } finally { await page.close(); }
});

test('editable content and unrelated words remain operational', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/content`);
    await expectNoSettingsControls(page,{ready:page.locator('main')});
  } finally { await page.close(); }
});

test('native buttons and composed accessible names permit settings entries', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/entries`);
    await expectNoSettingsControls(page,{ready:page.locator('main')});
  } finally { await page.close(); }
});

test('settings controls below the fold fail', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/below-fold`);
    assert.ok(await page.locator('input').evaluate(element => element.getBoundingClientRect().top > innerHeight));
    await assert.rejects(expectNoSettingsControls(page,{ready:page.locator('main')}),/configuration term.*directory/);
  } finally { await page.close(); }
});

test('the assertion requires an explicit app-ready condition', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/ready`);
    await assert.rejects(expectNoSettingsControls(page),/ready/);
    let awaited = false;
    await expectNoSettingsControls(page,{ready:async currentPage => {
      await currentPage.locator('[data-ready="true"]').waitFor();
      awaited = true;
    }});
    assert.equal(awaited,true);
  } finally { await page.close(); }
});

test('documented readiness waits for settings loaded after navigation', async () => {
  const page = await browser.newPage();
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let requested;
  const requestStarted = new Promise(resolve => { requested = resolve; });
  await page.route('**/settings-response',async route => {
    requested();
    await held;
    await route.fulfill({contentType:'text/html',body:'<input aria-label="Shared directory">'});
  });
  try {
    await page.goto(`${baseURL}/delayed`);
    await requestStarted;
    assert.deepEqual(await findSettingsControls(page),[]);
    const checking = assert.rejects(
      expectNoSettingsControls(page,{ready:page.locator('main[data-ready="true"]')}),
      /configuration term.*directory/,
    ).then(() => null,error => error);
    await page.evaluate(() => {});
    release();
    assert.equal(await checking,null);
  } finally {
    release();
    await page.close();
  }
});
