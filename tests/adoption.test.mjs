import './fonts.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {defaults,inspectPage} from '../audit.mjs';
import {auditRoute} from '../index.mjs';

const observationMs = 140;
const repetitions = 2;
const navigationDelayMs = 80;
test('decorative cropping is separate from real clipped text', async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    await page.setContent('<div style="width:100px;height:80px;overflow:hidden;position:relative"><canvas style="width:200px;height:160px"></canvas><span style="position:absolute;left:0;top:0">Background</span></div>');
    assert.deepEqual(await page.evaluate(inspectPage,defaults),[],'A cropped decorative canvas must not become a text finding, including when its container has an in-bounds label');
    await page.setContent('<div style="width:60px;height:15px;overflow:hidden;white-space:nowrap;font:16px Arial">Actual text spills outside its box</div>');
    const findings = await page.evaluate(inspectPage,defaults);
    assert.ok(findings.some(finding => finding.check === 'text'),'Real clipped text must remain covered');
  } finally { await browser.close(); }
});

test('SPA navigation ends source geometry observation but keeps earlier loading shifts', async () => {
  const server = createServer((request,response) => {
    const change = "history.pushState({},'', '/destination');document.querySelector('main').innerHTML='<h1>Destination</h1><p>Ready</p>'";
    const action = request.url === '/bad'
      ? `document.querySelector('#anchor').style.marginLeft='40px';setTimeout(()=>{${change}},${navigationDelayMs})`
      : change;
    response.setHeader('content-type','text/html');
    response.end(`<!doctype html><main><button onclick="${action}">Open</button><p id="anchor">Source content</p></main>`);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
    const page = await browser.newPage();
    const baseURL = `http://127.0.0.1:${server.address().port}`;
    const good = await auditRoute(page,{baseURL,route:'/good',observationMs,repetitions});
    assert.deepEqual(good.findings,[],'Replacing a source route must not count as shifting its removed controls');
    assert.equal(good.controls,1);
    assert.equal(good.resets.length,repetitions,'The navigation control still runs repeatedly');
    const bad = await auditRoute(page,{baseURL,route:'/bad',observationMs,repetitions});
    assert.ok(bad.findings.some(finding => finding.check === 'shift' && finding.selector === '#anchor'),'A real loading shift before the route changes must remain covered');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('bordered client clipping uses the rendered padding box', async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    const horizontal = 'width:9ch;border:2ch solid;overflow:hidden;white-space:nowrap;font:20px monospace';
    const cases = [
      {style:horizontal,text:'0000000000',direction:'horizontally'},
      {style:`${horizontal};transform:scale(.5);transform-origin:0 0`,text:'0000000000',direction:'horizontally'},
      {style:'width:100px;height:10px;border:20px solid;overflow:hidden;font:16px/20px monospace',text:'X',direction:'vertically'},
    ];
    for (const scenario of cases) {
      await page.setContent(`<div style="${scenario.style}">${scenario.text}</div>`);
      if (scenario.direction === 'horizontally') {
        assert.ok(await page.locator('div').evaluate(element => element.scrollWidth > element.clientWidth),'The fixture must actually overflow its client width');
      }
      const findings = await page.evaluate(inspectPage,defaults);
      assert.ok(findings.some(finding => finding.check === 'text' && finding.message.includes(scenario.direction)),`${scenario.direction} clipped text must remain detectable inside the border: ${JSON.stringify(findings)}`);
    }
  } finally { await browser.close(); }
});
