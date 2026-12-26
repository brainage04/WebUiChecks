import './fonts.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {defaults,inspectPage} from '../audit.mjs';

const usefulTableWidth = 600;
const wastedTableWidth = 900;
test('nested table text occupies a wide outer column without hiding genuine waste', async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    const styles = '<style>table{border-collapse:collapse}td,th{padding:8px;text-align:left}</style>';
    await page.setContent(`${styles}<table style="width:${usefulTableWidth}px"><tr><td><table style="width:100%"><tr><th>Label</th><th style="text-align:right">Count</th></tr><tr><td>A substantial nested description uses the available column width</td><td style="text-align:right">42</td></tr></table></td></tr></table>`);
    const healthy = await page.evaluate(inspectPage,defaults);
    assert.deepEqual(healthy,[],'Useful nested content must not count as an empty outer column');
    await page.setContent(`${styles}<table style="width:${wastedTableWidth}px"><tr><th>T</th></tr><tr><td>x</td></tr></table>`);
    const wasted = await page.evaluate(inspectPage,defaults);
    assert.ok(wasted.some(finding => finding.check === 'alignment' && finding.message.includes('empty space')),'A genuinely oversized sparse column must still fail');
  } finally { await browser.close(); }
});

test('icon boundary whitespace supplies visible spacing without hiding a zero-gap label', async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    const icon = '<svg width="16" height="16" aria-hidden="true"></svg>';
    const button = content => `<button style="font:16px monospace;white-space:pre">${content}</button>`;
    for (const content of [`${icon} Copy`,`Copy ${icon}`]) {
      await page.setContent(button(content));
      assert.deepEqual(await page.evaluate(inspectPage,defaults),[],'Whitespace separates visible icon and label');
    }
    await page.setContent(button(`${icon}Copy`));
    const findings = await page.evaluate(inspectPage,defaults);
    assert.ok(findings.some(finding => finding.check === 'spacing'),'Unspaced visible label must still fail');
  } finally { await browser.close(); }
});
