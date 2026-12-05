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
      expectNoSettingsControls(page),
      error => error.message.includes('#shared-directory') && error.message.includes('persistent toggle control') && !error.message.includes('#search'),
    );
  } finally { await page.close(); }
});

test('operational controls pass, and an operational toggle needs an explicit exception', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseURL}/good`);
    assert.deepEqual((await findSettingsControls(page)).map(finding => finding.label),['Turn alarm off']);
    await expectNoSettingsControls(page,{allowLabels:['^turn alarm off$']});
    await expectNoSettingsControls(page,{allow:['#alarm']});
  } finally { await page.close(); }
});
