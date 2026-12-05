import {test, expect} from '@playwright/test';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {defaults, inspectPage, startObservation} from './audit.mjs';
export {findSettingsControls,expectNoSettingsControls} from './settings-placement.mjs';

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
export const timeoutPolicy = Object.freeze({baseMs:30_000, actionMs:5_000, perControlOverheadMs:1_000, maximumMs:600_000});

export async function auditRoute(page, config) {
  const result = {findings:[],resets:[],excluded:[],controls:0};
  try { return await runAudit(page,config,result); }
  catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    if (!page.isClosed()) {
      try { await page.evaluate(() => window.__uiCheckObservation?.stop()); }
      catch (stopError) { result.observationError = stopError.stack ?? String(stopError); }
    }
    failure.uiCheckResult = result;
    throw failure;
  }
}

async function runAudit(page, {baseURL, route, interactions, setup, onDiscovered, ...overrides}, result) {
  const options = Object.fromEntries(Object.entries(defaults).map(([key,value]) => [key,overrides[key] ?? value]));
  for (const key of ['tolerance','errorDistance','minimumIconGap','minimumWasteWidth','tableInset','observationMs']) {
    if (!Number.isFinite(options[key]) || options[key] < 0) throw new Error(`${key} must be a nonnegative finite number`);
  }
  if (!Number.isInteger(options.repetitions) || options.repetitions < 1) throw new Error('repetitions must be a positive integer');
  if (!(options.maximumColumnWaste >= 0 && options.maximumColumnWaste < 1)) throw new Error('maximumColumnWaste must be in [0, 1)');
  const {findings,resets,excluded} = result;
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
  const selectors = [controlSelector,...(interactions ?? []).map(plan => plan.selector)].join(',');
  const discovered = await page.locator(selectors).evaluateAll((elements, overrides) => elements.map((element,index) => ({
    index, tag:element.tagName,type:element.type, editable:element.isContentEditable,
    overrideIndex:overrides.findIndex(selector => element.matches(selector)),
    ignored:!!element.closest('[data-ui-check-ignore]'),
  })), (interactions ?? []).map(plan => plan.selector));
  const inputValues = {number:'1',date:'2026-01-01',time:'12:00',month:'2026-01',week:'2026-W01','datetime-local':'2026-01-01T12:00',email:'ui@example.invalid',url:'https://example.invalid'};
  const plans = [];
  for (const item of discovered) {
    const plan = {
      index:item.index,
      action:item.tag === 'SELECT' ? 'select' : item.type === 'range' ? 'adjust' : item.type === 'color' ? 'custom' : item.editable || ['TEXTAREA','INPUT'].includes(item.tag) && !['button','submit','checkbox','radio','file','reset','image'].includes(item.type) ? 'fill' : 'click',
      value:inputValues[item.type],
      ...(interactions ?? [])[item.overrideIndex],
    };
    const locator = plan.selector ? page.locator(plan.selector) : page.locator(selectors).nth(plan.index);
    const reason = item.ignored ? 'Explicitly ignored subtree' : !await locator.isVisible() ? 'Not visible' : !await locator.isEnabled() ? 'Not enabled' : ['fill','select'].includes(plan.action) && !await locator.isEditable() ? 'Not editable' : undefined;
    if (reason) {
      if (item.overrideIndex !== -1) throw new Error(`Explicit interaction cannot run: ${plan.selector}: ${reason}`);
      excluded.push({control:plan.index,reason});
    } else plans.push(plan);
  }
  result.controls = plans.length;
  await onDiscovered?.(plans.length);
  for (const plan of plans) {
    const locator = plan.selector ? page.locator(plan.selector) : page.locator(selectors).nth(plan.index);
    const marker = 'data-ui-check-active';
    const selector = `[${marker}]`;
    const prepare = async () => {
      await load();
      if (await locator.count() !== 1) throw new Error(`Interaction must match exactly one control: ${plan.selector ?? plan.index}`);
      if (await locator.getAttribute('type') === 'file' && !plan.value) throw new Error('File input requires an explicit interaction with a fixture path');
      await locator.scrollIntoViewIfNeeded();
      await locator.evaluate((element,attribute) => element.setAttribute(attribute,''),marker);
      await page.evaluate(startObservation,{selector,options,expectedChanges:plan.expectedChanges ?? [],reportBinding:'__webUiCheckReport'});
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
  return result;
}

export function defineUiChecks(config) {
  if (!config?.baseURL || !Array.isArray(config.routes) || !config.routes.length) throw new Error('baseURL and a nonempty routes list are required');
  const matrix = config.matrix ?? defaultMatrix;
  if (!Array.isArray(matrix) || !matrix.length) throw new Error('matrix must be a nonempty array');
  for (const geometry of matrix) {
    if (!geometry || ![geometry.width,geometry.height,geometry.zoom,geometry.deviceScaleFactor].every(value => Number.isFinite(value) && value > 0)) throw new Error('Matrix values must be positive finite numbers');
  }
  if (config.timeoutMs !== undefined && (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0)) throw new Error('timeoutMs must be positive and finite');
  for (const geometry of matrix) {
    const {width,height,zoom,deviceScaleFactor} = geometry;
    for (const route of config.routes) test(`ui ${route} ${width}x${height} zoom=${zoom} scale=${deviceScaleFactor}`, async ({playwright},testInfo) => {
      testInfo.setTimeout(config.timeoutMs ?? Math.max(testInfo.timeout,timeoutPolicy.baseMs));
      const outputDir = join(config.outputDir ?? testInfo.outputPath('ui-checks'), `${testInfo.testId.replace(/[^a-z0-9_-]/gi,'_')}-${testInfo.retry}`);
      await mkdir(outputDir,{recursive:true});
      let browser, page, result, failure;
      try {
        browser = await playwright.chromium.launch({headless:true, executablePath:config.executablePath});
        const context = await browser.newContext({...config.contextOptions,viewport:{width:Math.round(width/zoom),height:Math.round(height/zoom)},deviceScaleFactor:deviceScaleFactor*zoom});
        context.setDefaultTimeout(timeoutPolicy.actionMs);
        page = await context.newPage();
        result = await auditRoute(page,{
          ...config,route,interactions:config.interactions?.[route],
          onDiscovered: count => testInfo.setTimeout(config.timeoutMs ?? Math.min(timeoutPolicy.maximumMs,Math.max(testInfo.timeout,timeoutPolicy.baseMs + count * (timeoutPolicy.perControlOverheadMs + (config.repetitions ?? defaults.repetitions) * (config.observationMs ?? defaults.observationMs))))),
        });
        expect(result.findings,JSON.stringify(result,null,2)).toEqual([]);
      } catch (error) {
        failure = error;
        result = {...(error.uiCheckResult ?? result),error:error.stack ?? String(error)};
      } finally {
        try {
          if (page && !page.isClosed()) {
            try { await page.screenshot({path:join(outputDir,'page.png'),fullPage:true}); }
            catch (error) { result = {...result,screenshotError:error.stack ?? String(error)}; failure ??= error; }
          }
          await writeFile(join(outputDir,'result.json'),JSON.stringify({route,geometry,...result},null,2));
          await testInfo.attach('ui-checks',{path:join(outputDir,'result.json'),contentType:'application/json'});
        } finally { await browser?.close(); }
      }
      if (failure) throw failure;
    });
  }
}
