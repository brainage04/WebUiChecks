import {test, expect} from '@playwright/test';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {defaults, inspectPage, startObservation} from './audit.mjs';

export const defaultMatrix = Object.freeze([
  {width:1280,height:900,zoom:1,deviceScaleFactor:1},
  {width:1280,height:900,zoom:2,deviceScaleFactor:1},
  {width:1280,height:900,zoom:4,deviceScaleFactor:1},
  {width:390,height:844,zoom:1,deviceScaleFactor:1},
  {width:1280,height:900,zoom:1,deviceScaleFactor:2},
  {width:1280,height:900,zoom:2,deviceScaleFactor:2},
  {width:1280,height:900,zoom:4,deviceScaleFactor:2},
  {width:390,height:844,zoom:1,deviceScaleFactor:2},
]);
const controlSelector = 'button,input:not([type="hidden"]),select,textarea,a[href],summary,[role="button"],[contenteditable="true"]';
const observations = new WeakMap();

export async function auditRoute(page, {baseURL, route, interactions, setup, ...overrides}) {
  const options = Object.fromEntries(Object.entries(defaults).map(([key,value]) => [key,overrides[key] ?? value]));
  for (const key of ['tolerance','errorDistance','minimumIconGap','minimumWasteWidth','tableInset','observationMs']) {
    if (!Number.isFinite(options[key]) || options[key] < 0) throw new Error(`${key} must be a nonnegative finite number`);
  }
  if (!Number.isInteger(options.repetitions) || options.repetitions < 1) throw new Error('repetitions must be a positive integer');
  if (!(options.maximumColumnWaste >= 0 && options.maximumColumnWaste < 1)) throw new Error('maximumColumnWaste must be in [0, 1)');
  const findings = [];
  const resets = [];
  if (!observations.has(page)) await page.exposeFunction('__webUiCheckReport',finding => observations.get(page)?.push(finding));
  observations.set(page,findings);
  const load = async () => {
    await page.goto(new URL(route,baseURL).href);
    await setup?.(page,route);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  };
  await load();
  for (const plan of interactions ?? []) {
    if (await page.locator(plan.selector).count() !== 1) throw new Error(`Interaction must match exactly one control: ${plan.selector}`);
  }
  findings.push(...await page.evaluate(inspectPage,options));
  const discovered = await page.locator(controlSelector).evaluateAll((elements, overrides) => elements.map((element,index) => ({
    index, tag:element.tagName,type:element.type, disabled:element.disabled,
    editable:element.isContentEditable,
    overrideIndex:overrides.findIndex(selector => element.matches(selector)),
    ignored:!!element.closest('[data-ui-check-ignore]'), visible:!!element.getClientRects().length,
  })), (interactions ?? []).map(plan => plan.selector));
  const inputValues = {number:'1',date:'2026-01-01',time:'12:00',month:'2026-01',week:'2026-W01','datetime-local':'2026-01-01T12:00',email:'ui@example.invalid',url:'https://example.invalid'};
  const plans = discovered.filter(item => item.visible && !item.disabled && !item.ignored).map(item => ({
    index:item.index,
    action:item.tag === 'SELECT' ? 'select' : item.type === 'range' ? 'adjust' : item.type === 'color' ? 'custom' : item.editable || ['TEXTAREA','INPUT'].includes(item.tag) && !['button','submit','checkbox','radio','file','reset','image'].includes(item.type) ? 'fill' : 'click',
    value:inputValues[item.type],
    ...(interactions ?? [])[item.overrideIndex],
  }));
  for (const plan of plans) {
    const locator = plan.selector ? page.locator(plan.selector) : page.locator(controlSelector).nth(plan.index);
    const marker = 'data-ui-check-active';
    const selector = `[${marker}]`;
    const prepare = async () => {
      await load();
      if (await locator.count() !== 1) throw new Error(`Interaction must match exactly one control: ${plan.selector ?? plan.index}`);
      if (await locator.getAttribute('type') === 'file' && !plan.value) throw new Error('File input requires an explicit interaction with a fixture path');
      await locator.scrollIntoViewIfNeeded();
      await locator.evaluate((element,attribute) => element.setAttribute(attribute,''),marker);
      await page.evaluate(startObservation,{selector,options,reportBinding:'__webUiCheckReport'});
    };
    await prepare();
    for (let repetition = 0; repetition < options.repetitions; repetition++) {
      if (plan.action === 'fill') await locator.fill(plan.value ?? (repetition % 2 ? '' : 'UI check'));
      else if (plan.action === 'select') {
        const values = await locator.locator('option:not([disabled])').evaluateAll(elements => elements.map(element => element.value));
        if (!values.length) throw new Error('Select has no enabled options');
        await locator.selectOption(plan.value ?? values[repetition % values.length]);
      } else if (plan.action === 'upload') await locator.setInputFiles(plan.value);
      else if (plan.action === 'adjust') { await locator.press('Home'); await locator.press('ArrowRight'); }
      else if (plan.action === 'custom') {
        if (typeof plan.run !== 'function') throw new Error('This control requires a custom interaction run(page, locator, repetition)');
        await plan.run(page,locator,repetition);
      } else if (plan.action === 'click') await locator.click({noWaitAfter:true});
      else throw new Error(`Unknown interaction action: ${plan.action}`);
      await page.waitForTimeout(options.observationMs);
      if (page.url() !== new URL(route,baseURL).href || !await page.locator(selector).count()) {
        await page.evaluate(() => window.__uiCheckObservation?.stop());
        findings.push(...await page.evaluate(inspectPage,options));
        resets.push({control:plan.selector ?? plan.index,repetition,reason:'Navigation or replaced control starts the next repetition from its route'});
        if (repetition + 1 < options.repetitions) await prepare();
        continue;
      }
      findings.push(...await page.evaluate(inspectPage,options));
    }
    await page.evaluate(() => window.__uiCheckObservation?.stop());
  }
  return {findings, resets, controls:plans.length};
}

export function defineUiChecks(config) {
  if (!config?.baseURL || !Array.isArray(config.routes) || !config.routes.length) throw new Error('baseURL and a nonempty routes list are required');
  for (const geometry of config.matrix ?? defaultMatrix) {
    const {width,height,zoom,deviceScaleFactor} = geometry;
    if (![width,height,zoom,deviceScaleFactor].every(value => Number.isFinite(value) && value > 0)) throw new Error('Matrix values must be positive finite numbers');
    for (const route of config.routes) test(`ui ${route} ${width}x${height} zoom=${zoom} scale=${deviceScaleFactor}`, async ({playwright},testInfo) => {
      const browser = await playwright.chromium.launch({headless:true, executablePath:config.executablePath});
      const context = await browser.newContext({...config.contextOptions,viewport:{width:Math.round(width/zoom),height:Math.round(height/zoom)},deviceScaleFactor:deviceScaleFactor*zoom});
      const page = await context.newPage();
      const outputDir = join(config.outputDir ?? testInfo.outputPath('ui-checks'), `${testInfo.testId.replace(/[^a-z0-9_-]/gi,'_')}-${testInfo.retry}`);
      await mkdir(outputDir,{recursive:true});
      let result;
      try {
        result = await auditRoute(page,{...config,route,interactions:config.interactions?.[route]});
        expect(result.findings,JSON.stringify(result,null,2)).toEqual([]);
      } catch (error) {
        result = {...result,error: error.stack ?? String(error)};
        throw error;
      } finally {
        try {
          await page.screenshot({path:join(outputDir,'page.png'),fullPage:true});
          await writeFile(join(outputDir,'result.json'),JSON.stringify({route,geometry,...result},null,2));
          await testInfo.attach('ui-checks',{path:join(outputDir,'result.json'),contentType:'application/json'});
        } finally { await browser.close(); }
      }
    });
  }
}
