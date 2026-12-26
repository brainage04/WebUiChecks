import './fonts.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from '@playwright/test';
import {auditRoute,builtRoutes} from '../index.mjs';

const observationMs = 100;
const repetitions = 3;
const page = body => `<!doctype html><html lang="en"><style>body{margin:8px}button{width:80px;height:44px}</style>${body}`;

test('a button that opens a modal is pressed again after the modal closes', async () => {
  const pages = {
    '/opens': page('<button id="open" onclick="drawer.showModal()">Menu</button><p id="below">Text</p><dialog id="drawer"><button autofocus>Close</button></dialog>'),
    '/moves': page('<button id="open" onclick="drawer.showModal();below.style.marginLeft=\'20px\'">Menu</button><p id="below">Text</p><dialog id="drawer"><button autofocus>Close</button></dialog>'),
    '/inside': page('<dialog id="drawer"><button id="stay" autofocus>Stay</button></dialog><script>drawer.showModal()</script>'),
  };
  const server = createServer((request,response) => { response.setHeader('content-type','text/html'); response.end(pages[request.url]); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    const browserPage = await browser.newPage();
    browserPage.setDefaultTimeout(2_000);
    const audit = route => auditRoute(browserPage,{baseURL:`http://127.0.0.1:${server.address().port}`,route,observationMs,repetitions});
    assert.deepEqual((await audit('/opens')).findings,[]);
    assert.ok((await audit('/moves')).findings.some(finding => finding.check === 'shift' && finding.selector === '#below'));
    const inside = await audit('/inside');
    assert.equal(inside.controls,1);
    assert.deepEqual(inside.findings,[],'A control inside the modal keeps it open');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('built routes list every page except redirects, and an unbuilt site is an error', async t => {
  const site = await mkdtemp(join(tmpdir(),'built-routes-'));
  t.after(() => rm(site,{recursive:true}));
  assert.throws(() => builtRoutes(site),/build the site first/);
  await mkdir(join(site,'blog','first.html'),{recursive:true});
  await mkdir(join(site,'old'));
  await Promise.all([
    writeFile(join(site,'index.html'),page('Home')),
    writeFile(join(site,'404.html'),page('Not found')),
    writeFile(join(site,'blog','post.html'),page('Post')),
    writeFile(join(site,'blog','first.html','index.html'),page('First')),
    writeFile(join(site,'old','index.html'),'<!doctype html><meta http-equiv="refresh" content="0;url=/blog/first.html/">'),
    writeFile(join(site,'app.js'),''),
  ]);
  assert.deepEqual(builtRoutes(site),['/','/404.html','/blog/first.html/','/blog/post.html']);
});
