import './fonts.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,writeFile,readFile,readdir,chmod} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {defineUiChecks} from '../index.mjs';

const root = resolve('test-results/consumers');
const runner = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const kit = pathToFileURL(resolve('index.mjs')).href;
const manyControlCount = 29;
const cleanupGraceMs = 5_000;
let server,baseURL;
before(async () => {
  server = createServer((request,response) => {
    response.setHeader('content-type','text/html');
    if (request.url === '/clean') { response.end('<!doctype html><title>Clean</title><button id="save" style="width:80px;height:30px">Save</button>'); return; }
    response.end(`<!doctype html><style>button{width:80px;height:30px}body{margin:8px}</style>${request.url === '/many' ? Array.from({length:manyControlCount},(_,index) => `<button id="b${index}">Save</button>`).join('') : '<div style="width:30px;overflow:hidden;white-space:nowrap">A long clipped status</div><button id="save">Save</button>'}`);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); });

async function runConsumer(name,source) {
  const directory = join(root,name);
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,'consumer.spec.mjs'),source);
  await writeFile(join(directory,'config.mjs'),`export default {testDir:${JSON.stringify(directory)},outputDir:${JSON.stringify(join(directory,'runner-output'))},timeout:30000};`);
  const child = spawn(process.execPath,[runner,'test','--config',join(directory,'config.mjs'),'--workers=1','--reporter=line'],{cwd:resolve('.'),env:process.env});
  let output = '';
  child.stdout.on('data',chunk => {output += chunk;});
  child.stderr.on('data',chunk => {output += chunk;});
  const code = await new Promise((resolve,reject) => {child.once('error',reject);child.once('close',resolve);});
  await writeFile(join(directory,'runner.log'),output);
  const artifacts = join(directory,'artifacts');
  let reports = [];
  try {
    const entries = await readdir(artifacts,{recursive:true});
    reports = await Promise.all(entries.filter(path => path.endsWith('result.json')).map(path => readFile(join(artifacts,path),'utf8').then(JSON.parse)));
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return {code,output,reports};
}
const header = `import {defineUiChecks} from ${JSON.stringify(kit)};\n`;
function config(name,extra) {
  return `defineUiChecks({baseURL:${JSON.stringify(baseURL)},routes:['/many'],matrix:[{width:1280,height:900,zoom:1,deviceScaleFactor:1}],load:false,keyboard:false,executablePath:process.env.CHROMIUM_PATH,outputDir:${JSON.stringify(join(root,name,'artifacts'))},${extra}});`;
}

test('empty matrix rejects configuration before registering zero tests', () => {
  assert.throws(() => defineUiChecks({baseURL:'http://127.0.0.1',routes:['/'],matrix:[]}),/nonempty/);
});

test('public runner budgets default observations for 29 healthy controls', async () => {
  const result = await runConsumer('many',header + config('many',''));
  assert.equal(result.code,0,result.output);
  assert.equal(result.reports.length,1);
  assert.equal(result.reports[0].controls,manyControlCount);
  assert.deepEqual(result.reports[0].findings,[]);
});

test('public runner retains partial findings and JSON when an action and screenshot fail', async () => {
  const name = 'failure';
  const artifacts = join(root,name,'artifacts');
  const source = header + `import {mkdir,readdir} from 'node:fs/promises'; import {join} from 'node:path';\n` + config(name,`routes:['/failure'],repetitions:1,observationMs:0,setup:async()=>{const [entry]=await readdir(${JSON.stringify(artifacts)}); await mkdir(join(${JSON.stringify(artifacts)},entry,'page.png'),{recursive:true});},interactions:{'/failure':[{selector:'#save',action:'custom',run:async()=>{throw new Error('deliberate action failure');}}]},`);
  const result = await runConsumer(name,source);
  assert.notEqual(result.code,0,result.output);
  assert.equal(result.reports.length,1,result.output);
  assert.ok(result.reports[0].findings.some(finding => finding.check === 'text'));
  assert.match(result.reports[0].error,/deliberate action failure/);
  assert.match(result.reports[0].screenshotError,/EISDIR|directory/i);
});

test('public runner closes launched Chromium when context creation fails', async () => {
  const name = 'context';
  const directory = join(root,name);
  await mkdir(directory,{recursive:true});
  const pidFile = join(directory,'browser.pid');
  const wrapper = join(directory,'chromium-wrapper');
  const executable = process.env.CHROMIUM_PATH;
  if (!executable) throw new Error('CHROMIUM_PATH is required for the browser-cleanup regression');
  await writeFile(wrapper,`#!/bin/sh\nprintf '%s' "$$" > ${JSON.stringify(pidFile)}\nexec ${JSON.stringify(executable)} "$@"\n`);
  await chmod(wrapper,0o755);
  const source = header + `import {test,expect} from '@playwright/test'; import {readFile} from 'node:fs/promises';\n` + config(name,`executablePath:${JSON.stringify(wrapper)},contextOptions:{storageState:${JSON.stringify(join(directory,'missing-state.json'))}},`) + `\ntest.afterAll(async()=>{const pid=Number(await readFile(${JSON.stringify(pidFile)},'utf8'));await expect.poll(()=>{try{process.kill(pid,0);return true;}catch(error){if(error.code==='ESRCH')return false;throw error;}},{timeout:${cleanupGraceMs}}).toBe(false);console.log('browser cleanup checked');});`;
  const result = await runConsumer(name,source);
  assert.notEqual(result.code,0,result.output);
  assert.match(result.output,/browser cleanup checked/);
  assert.equal(result.reports.length,1,result.output);
  assert.match(result.reports[0].error,/missing-state/);
});

test('default registration also runs the load and keyboard checks', async () => {
  const name = 'defaults';
  const source = header + `defineUiChecks({baseURL:${JSON.stringify(baseURL)},routes:['/clean'],matrix:[{width:1280,height:900,zoom:1,deviceScaleFactor:1}],executablePath:process.env.CHROMIUM_PATH,outputDir:${JSON.stringify(join(root,name,'artifacts'))},load:{settleMs:200,scrollStepMs:50}});`;
  const result = await runConsumer(name,source);
  assert.equal(result.code,0,result.output);
  assert.equal(result.reports.length,3,result.output);
  assert.ok(result.reports.some(report => report.network === '3g'),'load report is missing');
  assert.ok(result.reports.some(report => report.keyboard?.stops.length === 1),'keyboard report is missing');
});

test('a zoom-only matrix registers the layout check alone when load and keyboard are disabled', async () => {
  const source = header + `defineUiChecks({baseURL:${JSON.stringify(baseURL)},routes:['/clean'],matrix:[{width:1280,height:900,zoom:2,deviceScaleFactor:1}],load:false,keyboard:false,executablePath:process.env.CHROMIUM_PATH,outputDir:${JSON.stringify(join(root,'zoomonly','artifacts'))}});`;
  const result = await runConsumer('zoomonly',source);
  assert.equal(result.code,0,result.output);
  assert.equal(result.reports.length,1,result.output);
  assert.equal(result.reports[0].network,undefined);
  assert.equal(result.reports[0].keyboard,undefined);
});
