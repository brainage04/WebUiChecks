import {test, expect} from '@playwright/test';
import {isDeepStrictEqual} from 'node:util';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {defaults, inspectPage, startObservation} from './audit.mjs';
import {auditLoad, loadDefaults} from './load.mjs';
import {auditKeyboard, keyboardDefaults} from './keyboard.mjs';
import {auditUx} from './ux.mjs';
export {auditUx};
export {auditPointer} from './ux.mjs';
export {network3G, sessionWindowShift} from './load.mjs';
export {keyboardDefaults} from './keyboard.mjs';
export {builtRoutes} from './routes.mjs';
export {findSettingsControls,expectNoSettingsControls} from './settings-placement.mjs';

export function pairSheet(candidates) {
  const pairs = candidates.filter(({before,after}) => {
    for (const side of [before,after]) {
      if (!(side.pixels instanceof Uint8Array) || !side.pixels.length || !side.measurements) {
        throw new Error('Each side needs decoded pixels and measurements');
      }
    }
    return !isDeepStrictEqual(before.measurements,after.measurements) || !isDeepStrictEqual(before.pixels,after.pixels);
  });
  if (!pairs.length) throw new Error('No changed pairs for this sheet');
  return {pairs,dropped:candidates.length-pairs.length};
}

export const defaultMatrix = Object.freeze([
  {width:1280,height:900,zoom:1,deviceScaleFactor:1},
  {width:1280,height:800,zoom:1,deviceScaleFactor:1},
  {width:1600,height:900,zoom:1,deviceScaleFactor:1},
  {width:1280,height:900,zoom:2,deviceScaleFactor:1},
  {width:1280,height:900,zoom:4,deviceScaleFactor:1},
  {width:390,height:844,zoom:1,deviceScaleFactor:1,touch:true},
  {width:1280,height:900,zoom:1,deviceScaleFactor:2},
  {width:1280,height:900,zoom:2,deviceScaleFactor:2},
  {width:1280,height:900,zoom:4,deviceScaleFactor:2},
  {width:390,height:844,zoom:1,deviceScaleFactor:2,touch:true},
]);
const controlSelector = 'button,input:not([type="hidden"]),select,textarea,a[href],summary,[role="button"],[contenteditable="true"]';
const observations = new WeakMap();
const activeMarker = 'data-ui-check-active';
export const timeoutPolicy = Object.freeze({baseMs:60_000, actionMs:5_000, perControlOverheadMs:4_000, maximumMs:600_000, loadMs:180_000, keyboardMs:180_000, screenshotMs:30_000});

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

// A page may show content only once it scrolls into view, and that content is invisible to the checks until then.
async function showAll(page) {
  await page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    const start = scrollY, step = innerHeight/2;
    for (let top = step; top < document.documentElement.scrollHeight; top += step) {
      scrollTo({top,behavior:'instant'});
      await frame();
      await frame();
    }
    scrollTo({top:start,behavior:'instant'});
    await frame();
  });
  await settle(page);
}

// Colours and positions halfway through a transition belong to neither state.
async function settle(page, {skip = false} = {}) {
  await page.evaluate(async skip => {
    // A page behind another tab gets no frames, and a busy runner takes hundreds of milliseconds for one.
    const longestFrameMs = 1000;
    const within = start => new Promise(resolve => { start(resolve); setTimeout(resolve,longestFrameMs); });
    const frame = () => within(requestAnimationFrame);
    await frame();
    // What just scrolled into view starts its animation once the page's observers are told. A new observer is told no earlier.
    let observer;
    await within(resolve => { observer = new IntersectionObserver(resolve); observer.observe(document.documentElement); });
    observer.disconnect();
    await frame();
    await Promise.all(document.getAnimations()
      .filter(animation => animation.playState === 'running' && animation.timeline === document.timeline && Number.isFinite(animation.effect.getComputedTiming().endTime))
      .map(animation => {
        if (skip) animation.finish();
        return animation.finished.catch(() => undefined);
      }));
  },skip);
}

function insideFrame(request) {
  try { return !!request.frame().parentFrame(); }
  catch { return false; } // Playwright throws for a new tab's first request, which comes before its frame exists.
}

async function runAudit(page, {baseURL, route, interactions, setup, onDiscovered, touch, ...overrides}, result) {
  const options = {...Object.fromEntries(Object.entries(defaults).map(([key,value]) => [key,overrides[key] ?? value])),touch:!!touch};
  for (const key of ['tolerance','errorDistance','minimumIconGap','minimumWasteWidth','tableInset','observationMs','touchTargetMinimum']) {
    if (!Number.isFinite(options[key]) || options[key] < 0) throw new Error(`${key} must be a nonnegative finite number`);
  }
  if (!Number.isInteger(options.repetitions) || options.repetitions < 1) throw new Error('repetitions must be a positive integer');
  if (!(options.maximumColumnWaste >= 0 && options.maximumColumnWaste < 1)) throw new Error('maximumColumnWaste must be in [0, 1)');
  const {findings,resets,excluded} = result;
  if (!observations.has(page)) {
    // Playwright does not report a tab that gets the empty answer. It would stay open over the page, which Chrome then draws once a second.
    await page.addInitScript(() => addEventListener('click',event => {
      const link = event.target.closest?.('a[target]');
      if (!link) return;
      const target = link.getAttribute('target');
      link.removeAttribute('target');
      setTimeout(() => link.setAttribute('target',target));
    },{capture:true}));
    await page.exposeFunction('__webUiCheckReport',finding => observations.get(page)?.push(finding));
  }
  observations.set(page,findings);
  // A tab that a link opens can take the size away from the page that is being watched.
  const closeTab = tab => tab.close().then(() => page.bringToFront()).catch(() => undefined);
  page.on('popup',closeTab);
  // Another site is not under test: an empty answer to a link that leads there keeps the page where it is.
  const leavesSite = url => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin;
  const stay = route => {
    const request = route.request();
    return request.isNavigationRequest() && !insideFrame(request) ? route.fulfill({status:204}) : route.fallback();
  };
  await page.context().route(leavesSite,stay);
  try { return await auditControls(); }
  finally {
    page.off('popup',closeTab);
    await page.context().unroute(leavesSite,stay);
  }

  async function auditControls() {
  const load = async (path = route) => {
    await page.goto(new URL(path,baseURL).href);
    await setup?.(page,path);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  };
  let shared;
  const first = overrides.routes?.[0];
  if (overrides.ux && first && first !== route) {
    await load(first);
    await showAll(page);
    const {width,roles,categories,legends} = await auditUx(page,options);
    shared = {width,roles,categories,legends,geometry:{}};
  }
  const loadStart = Date.now();
  await load();
  const loadMs = Date.now()-loadStart;
  await showAll(page);
  const source = page.url();
  for (const plan of interactions ?? []) {
    if (await page.locator(plan.selector).count() !== 1) throw new Error(`Interaction must match exactly one control: ${plan.selector}`);
  }
  const inspected = new Set();
  const inspect = async () => {
    await settle(page);
    // The same document with the same focus, field values and size gives the same findings.
    const state = await page.evaluate(marker => {
      const every = [...document.querySelectorAll('*')];
      const live = every.flatMap((element,index) => element.matches('input,select,textarea,:popover-open,:modal') ? [index,element.value,element.checked] : []);
      return [location.href,innerWidth,every.indexOf(document.activeElement),JSON.stringify(live),document.documentElement.outerHTML.replaceAll(` ${marker}=""`,'')].join('\n');
    },activeMarker);
    if (inspected.has(state)) return;
    inspected.add(state);
    findings.push(...await page.evaluate(inspectPage,options));
    if (overrides.ux) {
      const reference = page.url() === source ? result.ux ?? shared : undefined;
      const {findings:issues,excluded:skipped,...measurements} = await auditUx(page,{...options,reference});
      findings.push(...issues);
      excluded.push(...skipped);
      result.ux ??= measurements;
    }
  };
  await inspect();
  if (result.ux && Object.keys(result.ux.geometry).length) {
    const {width,height} = result.ux;
    try {
      await page.setViewportSize({width:width+1,height});
      const adjacent = await auditUx(page,{...options,reference:result.ux});
      findings.push(...adjacent.findings.filter(issue => issue.check === 'jump' || issue.check === 'vanished'));
      for (const key of Object.keys(adjacent.geometry)) {
        if (!Object.hasOwn(result.ux.geometry,key)) findings.push({check:'vanished',selector:`[data-ui-measure="${key}"]`,message:`No visible box at ${width}px`});
      }
    } finally { await page.setViewportSize({width,height}); }
  }
  const selectors = [controlSelector,...(interactions ?? []).map(plan => plan.selector)].join(',');
  const discovered = await page.locator(selectors).evaluateAll((elements, overrides) => elements.map((element,index) => ({
    index, path:(() => {
      const steps = [];
      for (let current = element; current !== document.documentElement; current = current.parentElement) {
        if (current.id && document.querySelectorAll(`#${CSS.escape(current.id)}`).length === 1) return [`#${CSS.escape(current.id)}`,...steps].join(' > ');
        steps.unshift(`${current.localName}:nth-child(${[...current.parentElement.children].indexOf(current)+1})`);
      }
      return ['html',...steps].join(' > ');
    })(), tag:element.tagName,type:element.type, editable:element.isContentEditable,
    overrideIndex:overrides.findIndex(selector => element.matches(selector)),
    ignored:!!element.closest('[data-ui-check-ignore]'),
    offPage:(rect => {
      let pinned = false;
      for (let current = element; current && !pinned; current = current.parentElement) pinned = getComputedStyle(current).position === 'fixed';
      const left = pinned ? 0 : -scrollX;
      const top = pinned ? 0 : -scrollY;
      return rect.right <= left || rect.bottom <= top;
    })(element.getBoundingClientRect()),
  })), (interactions ?? []).map(plan => plan.selector));
  const inputValues = {number:'1',date:'2026-01-01',time:'12:00',month:'2026-01',week:'2026-W01','datetime-local':'2026-01-01T12:00',email:'ui@example.invalid',url:'https://example.invalid'};
  const plans = [];
  for (const item of discovered) {
    const plan = {
      index:item.index,
      path:item.path,
      action:item.tag === 'SELECT' ? 'select' : item.type === 'range' ? 'adjust' : item.type === 'color' ? 'custom' : item.editable || ['TEXTAREA','INPUT'].includes(item.tag) && !['button','submit','checkbox','radio','file','reset','image'].includes(item.type) ? 'fill' : 'click',
      value:inputValues[item.type],
      ...(interactions ?? [])[item.overrideIndex],
    };
    const locator = plan.selector ? page.locator(plan.selector) : page.locator(plan.path);
    const reason = item.ignored ? 'Explicitly ignored subtree' : item.offPage ? 'Positioned off the page until focused, covered by the keyboard test' : !await locator.isVisible() ? 'Not visible' : !await locator.isEnabled() ? 'Not enabled' : ['fill','select'].includes(plan.action) && !await locator.isEditable() ? 'Not editable' : undefined;
    if (reason) {
      if (item.overrideIndex !== -1) throw new Error(`Explicit interaction cannot run: ${plan.selector}: ${reason}`);
      excluded.push({control:plan.index,reason});
    } else plans.push(plan);
  }
  result.controls = plans.length;
  await onDiscovered?.(plans.length,loadMs);
  for (const plan of plans) {
    const locator = plan.selector ? page.locator(plan.selector) : page.locator(plan.path);
    const selector = `[${activeMarker}]`;
    const prepare = async () => {
      await load();
      if (await locator.count() !== 1) throw new Error(`Interaction must match exactly one control: ${plan.selector ?? plan.index}`);
      if (await locator.getAttribute('type') === 'file' && !plan.value) throw new Error('File input requires an explicit interaction with a fixture path');
      await locator.scrollIntoViewIfNeeded();
      // The first inspection watched the page arrive, so later loads go straight to its end.
      await settle(page,{skip:true});
      await locator.evaluate((element,attribute) => element.setAttribute(attribute,''),activeMarker);
      const expectedChanges = await locator.evaluate((element,entries) => entries.filter(entry => !entry.controls || element.matches(entry.controls)).flatMap(entry => entry.changes ?? entry),[...overrides.expectedChanges ?? [],...plan.expectedChanges ?? []]);
      await page.evaluate(startObservation,{selector,options,expectedChanges,reportBinding:'__webUiCheckReport'});
    };
    await prepare();
    for (let repetition = 0; repetition < options.repetitions; repetition++) {
      // An open modal makes every control outside it unreachable, the one that opened it included.
      if (repetition && await locator.evaluate(control => document.querySelector('dialog:modal')?.contains(control) === false)) await page.keyboard.press('Escape');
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
      } else if (plan.action === 'click') await (touch ? locator.tap({noWaitAfter:true}) : locator.click({noWaitAfter:true}));
      else throw new Error(`Unknown interaction action: ${plan.action}`);
      await page.waitForTimeout(options.observationMs);
      if (page.url() !== new URL(route,baseURL).href || !await page.locator(selector).count()) {
        await page.waitForLoadState();
        await page.evaluate(() => window.__uiCheckObservation?.stop());
        const address = url => { const {pathname,search} = new URL(url,baseURL); return pathname+search; };
        const ownTest = address(page.url()) !== address(route) && overrides.routes?.includes(address(page.url()));
        if (!ownTest && await page.evaluate(() => document.contentType === 'text/html')) await inspect();
        resets.push({control:plan.selector ?? plan.index,repetition,reason:'Navigation or replaced control starts the next repetition from its route'});
        if (ownTest) break;
        if (repetition + 1 < options.repetitions) await prepare();
        continue;
      }
      await inspect();
    }
    await page.evaluate(() => window.__uiCheckObservation?.stop());
  }
  return result;
  }
}

function validateGeometry(matrix) {
  if (!Array.isArray(matrix) || !matrix.length) throw new Error('matrix must be a nonempty array');
  for (const geometry of matrix) {
    if (!geometry || ![geometry.width,geometry.height,geometry.zoom,geometry.deviceScaleFactor].every(value => Number.isFinite(value) && value > 0)) throw new Error('Matrix values must be positive finite numbers');
  }
}

// Load and keyboard checks run at one geometry per width and input type: 100% zoom at the lowest device scale.
export function profileGeometries(matrix) {
  const profiles = new Map();
  for (const geometry of matrix.filter(candidate => candidate.zoom === 1)) {
    const key = `${geometry.width}x${geometry.height}${geometry.touch ? ' touch' : ''}`;
    if (!profiles.has(key) || geometry.deviceScaleFactor < profiles.get(key).deviceScaleFactor) profiles.set(key,geometry);
  }
  if (!profiles.size) throw new Error('The load and keyboard checks need a matrix entry with zoom 1; add one or set load and keyboard to false');
  return [...profiles.values()];
}

function contextFor(config, {width,height,zoom,deviceScaleFactor,touch}) {
  return {...config.contextOptions,viewport:{width:Math.round(width/zoom),height:Math.round(height/zoom)},deviceScaleFactor:deviceScaleFactor*zoom,...(touch ? {hasTouch:true,isMobile:true} : {})};
}

async function runGenerated({playwright,testInfo,config,geometry,route,timeoutMs,run}) {
  testInfo.setTimeout(config.timeoutMs ?? Math.max(testInfo.timeout,timeoutMs));
  const outputDir = join(config.outputDir ?? testInfo.outputPath('ui-checks'), `${testInfo.testId.replace(/[^a-z0-9_-]/gi,'_')}-${testInfo.retry}`);
  await mkdir(outputDir,{recursive:true});
  let browser, page, result, failure;
  try {
    browser = await playwright.chromium.launch({headless:true, executablePath:config.executablePath, args:['--disable-gpu']});
    const context = await browser.newContext(contextFor(config,geometry));
    context.setDefaultTimeout(timeoutPolicy.actionMs);
    page = await context.newPage();
    result = await run(page);
    expect(result.findings,JSON.stringify(result,null,2)).toEqual([]);
  } catch (error) {
    failure = error;
    result = {...(error.uiCheckResult ?? result),error:error.stack ?? String(error)};
  } finally {
    try {
      if (page && !page.isClosed()) {
        try { await page.screenshot({path:join(outputDir,'page.png'),fullPage:true,timeout:timeoutPolicy.screenshotMs}); }
        catch (error) { result = {...result,screenshotError:error.stack ?? String(error)}; failure ??= error; }
      }
      await writeFile(join(outputDir,'result.json'),JSON.stringify({route,geometry,...result},null,2));
      await testInfo.attach('ui-checks',{path:join(outputDir,'result.json'),contentType:'application/json'});
    } finally { await browser?.close(); }
  }
  if (failure) throw failure;
}

async function retainPartialResult(result, action) {
  try { return await action(); }
  catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.uiCheckResult = result;
    throw failure;
  }
}

export function defineUiChecks(config) {
  if (!config?.baseURL || !Array.isArray(config.routes) || !config.routes.length) throw new Error('baseURL and a nonempty routes list are required');
  const matrix = config.matrix ?? defaultMatrix;
  validateGeometry(matrix);
  const profiles = config.load === false && config.keyboard === false ? [] : profileGeometries(matrix);
  if (config.timeoutMs !== undefined && (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0)) throw new Error('timeoutMs must be positive and finite');
  for (const geometry of matrix) {
    const {width,height,zoom,deviceScaleFactor,touch} = geometry;
    for (const route of config.routes) test(`ui ${route} ${width}x${height} zoom=${zoom} scale=${deviceScaleFactor}${touch ? ' touch' : ''}`, async ({playwright},testInfo) => {
      await runGenerated({playwright,testInfo,config,geometry,route,timeoutMs:timeoutPolicy.baseMs,run:page => auditRoute(page,{
        ...config,route,interactions:config.interactions?.[route],touch,
        onDiscovered: (count,loadMs) => testInfo.setTimeout(config.timeoutMs ?? Math.min(timeoutPolicy.maximumMs,Math.max(testInfo.timeout,timeoutPolicy.baseMs + count * (timeoutPolicy.perControlOverheadMs + loadMs + (config.repetitions ?? defaults.repetitions) * (config.observationMs ?? defaults.observationMs))))),
      })});
    });
  }
  const auditOptions = touch => ({...Object.fromEntries(Object.entries(defaults).map(([key,value]) => [key,config[key] ?? value])),touch:!!touch});
  if (config.load !== false) {
    const load = config.load ?? {};
    for (const geometry of profiles) for (const route of config.routes) test(`load ${route} ${geometry.width}x${geometry.height}${geometry.touch ? ' touch' : ''} ${(load.network ?? loadDefaults.network).name} cache disabled`, async ({playwright},testInfo) => {
      const result = {findings:[]};
      await runGenerated({playwright,testInfo,config,geometry,route,timeoutMs:timeoutPolicy.loadMs,run:page => retainPartialResult(result,() => auditLoad(page,{baseURL:config.baseURL,route,setup:config.setup,load,audit:auditOptions(geometry.touch)},result))});
    });
  }
  if (config.keyboard !== false) {
    const keyboard = config.keyboard ?? {};
    for (const geometry of profiles) for (const route of config.routes) test(`keyboard ${route} ${geometry.width}x${geometry.height}${geometry.touch ? ' touch' : ''}`, async ({playwright},testInfo) => {
      const result = {findings:[],resets:[],excluded:[],controls:0};
      await runGenerated({playwright,testInfo,config,geometry,route,timeoutMs:timeoutPolicy.keyboardMs,run:page => retainPartialResult(result,() => auditKeyboard(page,{baseURL:config.baseURL,route,setup:config.setup,keyboard,ux:config.ux,result}))});
    });
  }
}
