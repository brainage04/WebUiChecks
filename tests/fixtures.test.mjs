import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {fixture,checks} from './fixtures.mjs';
import {auditRoute,defaultMatrix} from '../index.mjs';
let browser,server,baseURL;
const results = [];
before(async () => {
  server = createServer((request,response) => {
    const [,check,variant] = request.url.split('/');
    try { response.setHeader('content-type','text/html'); response.end(fixture(check,variant === 'bad')); }
    catch { response.writeHead(404);response.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
  await mkdir('test-results',{recursive:true});
  await writeFile('test-results/fixtures.json',JSON.stringify(results,null,2));
});
for (const check of checks) test(`${check}: bad fails and good passes across viewport, zoom and scale matrix`, async () => {
  const expected = {matrix:'text',alignment:'alignment',shift:'shift',error:'error',spacing:'spacing',text:'text'}[check];
  let failures = 0;
  for (const geometry of defaultMatrix) {
    const context = await browser.newContext({viewport:{width:Math.round(geometry.width/geometry.zoom),height:Math.round(geometry.height/geometry.zoom)},deviceScaleFactor:geometry.deviceScaleFactor*geometry.zoom});
    try {
      const page = await context.newPage();
      for (const variant of ['bad','good']) {
        const result = await auditRoute(page,{baseURL,route:`/${check}/${variant}`,observationMs:120,repetitions:2});
        results.push({check,variant,geometry,...result});
        if (variant === 'bad') {
          const caught = result.findings.some(finding => finding.check === expected);
          if (check !== 'matrix' || geometry.width/geometry.zoom < 900) assert.ok(caught,`${check} bad fixture escaped at ${JSON.stringify(geometry)}: ${JSON.stringify(result)}`);
          if (caught) failures++;
        } else assert.deepEqual(result.findings,[],`${check} good fixture at ${JSON.stringify(geometry)}`);
      }
    } finally { await context.close(); }
  }
  assert.ok(failures > 0, `${check} must reject its bad fixture`);
});
