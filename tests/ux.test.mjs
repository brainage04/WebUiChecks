import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {defaults, inspectPage} from '../audit.mjs';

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
