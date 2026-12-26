import './fonts.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {auditRoute} from '../index.mjs';

const observationMs = 40;
test('shift diagnostics identify each causing control and observation time', async () => {
  const server = createServer((_request,response) => {
    response.setHeader('content-type','text/html');
    response.end(`<!doctype html><button id="stats:menu" onclick="document.querySelector('#anchor').style.marginLeft='40px'">Stats</button><button onclick="document.querySelector('#anchor').style.marginLeft='80px'">Rating</button><div id="anchor">Content</div>`);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
    const page = await browser.newPage();
    const baseURL = `http://127.0.0.1:${server.address().port}`;
    const result = await auditRoute(page,{baseURL,route:'/',observationMs,repetitions:1});
    const shifts = result.findings.filter(finding => finding.check === 'shift' && finding.selector === '#anchor');
    assert.equal(shifts.length,2,'Both real controls must move the anchor');
    assert.equal(new Set(shifts.map(finding => finding.interactionSelector)).size,2,'Each control must identify its own shift');
    const labels = [];
    for (const finding of shifts) {
      assert.ok(Number.isFinite(finding.elapsedMs) && finding.elapsedMs >= 0,'A finding must carry elapsed observation time');
      assert.notEqual(finding.interactionSelector,'[data-ui-check-active]');
      assert.ok(finding.message.includes(finding.interactionSelector));
      labels.push(await page.locator(finding.interactionSelector).textContent());
    }
    assert.deepEqual(labels,['Stats','Rating'],'Reported selectors must resolve to the actual controls, including escaped IDs and an idless control');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
