import {inspectPage} from './audit.mjs';

// Chrome DevTools "3G" preset: front_end/core/sdk/NetworkManager.ts, Slow3GConditions.
export const network3G = Object.freeze({
  name: '3g',
  latencyMs: 400 * 5,
  downloadBytesPerSecond: 500 * 1000 / 8 * 0.8,
  uploadBytesPerSecond: 500 * 1000 / 8 * 0.8,
});

export const loadDefaults = Object.freeze({
  network: network3G,
  // web.dev "good" Cumulative Layout Shift threshold.
  shiftThreshold: 0.1,
  // Time after the load event during which late shifts still count.
  settleMs: 1500,
  // Scroll steps reveal lazy-loaded content that shifts layout.
  scrollStepMs: 250,
  loadTimeoutMs: 120_000,
});

// Serialized into every document before its scripts run.
function observeShifts() {
  const describe = node => {
    if (!node) return 'unknown';
    if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    if (!node) return 'unknown';
    if (node.id) return `#${node.id}`;
    const classes = typeof node.className === 'string' && node.className.trim() ? `.${node.className.trim().split(/\s+/).join('.')}` : '';
    return `${node.tagName.toLowerCase()}${classes}`;
  };
  const entries = [];
  window.__uiLoadShifts = entries;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      entries.push({
        value: entry.value, startTime: entry.startTime, hadRecentInput: entry.hadRecentInput,
        sources: entry.sources.map(source => ({selector: describe(source.node), previous: source.previousRect.toJSON(), current: source.currentRect.toJSON()})),
      });
    }
  }).observe({type: 'layout-shift', buffered: true});
}

// Cumulative Layout Shift as web.dev defines it, except that hadRecentInput is ignored: the load check sends no input, and Chromium's isMobile
// emulation reports every shift as input-driven (verified: isMobile:true gives hadRecentInput true, hasTouch alone gives false): the largest session window, where a window ends after a 1 s gap or 5 s total.
export function sessionWindowShift(entries) {
  const sessionGapMs = 1000, sessionMaxMs = 5000;
  let best = {value: 0, entries: []}, current = {value: 0, entries: []};
  for (const entry of entries) {
    const last = current.entries.at(-1), first = current.entries[0];
    if (last && (entry.startTime - last.startTime > sessionGapMs || entry.startTime - first.startTime > sessionMaxMs)) current = {value: 0, entries: []};
    current.value += entry.value;
    current.entries.push(entry);
    if (current.value > best.value) best = {value: current.value, entries: [...current.entries]};
  }
  return best;
}

export async function auditLoad(page, {baseURL, route, setup, load, audit}, result) {
  const options = {...loadDefaults, ...Object.fromEntries(Object.entries(load ?? {}).filter(([,value]) => value !== undefined))};
  const {network} = options;
  const problems = {requestFailures: [], httpErrors: [], pageErrors: [], consoleErrors: []};
  const requestFailureIgnored = failure => /ERR_ABORTED/.test(failure ?? '');
  page.on('requestfailed', request => { if (!requestFailureIgnored(request.failure()?.errorText)) problems.requestFailures.push({url: request.url(), error: request.failure()?.errorText}); });
  page.on('response', response => { if (response.status() >= 400) problems.httpErrors.push({url: response.url(), status: response.status()}); });
  page.on('pageerror', error => problems.pageErrors.push(error.stack ?? String(error)));
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.consoleErrors.push(message.text()); });
  await page.addInitScript(observeShifts);
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled', {cacheDisabled: true});
  await session.send('Network.emulateNetworkConditions', {offline: false, latency: network.latencyMs, downloadThroughput: network.downloadBytesPerSecond, uploadThroughput: network.uploadBytesPerSecond});
  const startedAt = Date.now();
  await page.goto(new URL(route, baseURL).href, {waitUntil: 'load', timeout: options.loadTimeoutMs});
  result.loadMs = Date.now() - startedAt;
  await setup?.(page, route);
  const {pageHeight, viewportHeight} = await page.evaluate(() => ({pageHeight: document.documentElement.scrollHeight, viewportHeight: innerHeight}));
  for (let top = viewportHeight; top < pageHeight; top += viewportHeight) {
    await page.evaluate(top => scrollTo(0, top), top);
    await page.waitForTimeout(options.scrollStepMs);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(options.settleMs);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const entries = await page.evaluate(() => window.__uiLoadShifts);
  const total = entries.reduce((sum, entry) => sum + entry.value, 0);
  const worst = sessionWindowShift(entries);
  result.layoutShift = {value: worst.value, total, threshold: options.shiftThreshold, entries};
  result.network = network.name;
  result.problems = problems;
  if (worst.value > options.shiftThreshold) {
    const culprits = [...new Set(worst.entries.flatMap(entry => entry.sources.map(source => source.selector)))];
    result.findings.push({check: 'load-shift', selector: culprits[0] ?? 'document', message: `Layout shifts by ${worst.value.toFixed(3)} (limit ${options.shiftThreshold}) while loading on ${network.name} with the cache disabled; moved: ${culprits.join(', ') || 'unknown'}`});
  }
  for (const failure of problems.requestFailures) result.findings.push({check: 'load-error', selector: failure.url, message: `Request failed: ${failure.error}`});
  for (const failure of problems.httpErrors) result.findings.push({check: 'load-error', selector: failure.url, message: `Request returned HTTP ${failure.status}`});
  for (const error of problems.pageErrors) result.findings.push({check: 'load-error', selector: 'window', message: `Uncaught error: ${error.split('\n')[0]}`});
  for (const error of problems.consoleErrors) result.findings.push({check: 'load-error', selector: 'console', message: `Console error: ${error}`});
  result.findings.push(...await page.evaluate(inspectPage, audit));
  return result;
}
