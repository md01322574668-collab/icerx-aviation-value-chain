import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {accessSync, constants} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {isAbsolute, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {chromium} from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = '/aviation-value-chain/';
const contentTypes = {'js':'text/javascript','css':'text/css','json':'application/json','html':'text/html'};

function chromePath() {
  const override = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (override) {
    assert.ok(isAbsolute(override), 'PLAYWRIGHT_CHROMIUM_EXECUTABLE must be an absolute path');
    accessSync(override, constants.X_OK);
    return override;
  }
  for (const name of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']) {
    try { accessSync(name, constants.X_OK); return name; } catch { /* Try the next path. */ }
  }
  throw Error('Browser E2E requires Google Chrome (as shipped on GitHub Ubuntu runners) or PLAYWRIGHT_CHROMIUM_EXECUTABLE=/absolute/path');
}

async function builtSite(out, staticMode) {
  let server;
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js','build','--outDir',out], {
      cwd:root, env:{...process.env,VITE_STATIC_PREVIEW:staticMode ? '1' : '0',VITE_BASE_PATH:base},
      timeout:30_000,stdio:'pipe',
    });
    server = createServer(async (request,response) => {
      const path = new URL(request.url,'http://localhost').pathname;
      if (!path.startsWith(base)) { response.writeHead(404).end(); return; }
      const local = resolve(out, path.slice(base.length) || 'index.html');
      if (!local.startsWith(out + sep)) { response.writeHead(404).end(); return; }
      try {
        const data = await readFile(local);
        response.writeHead(200, {'Content-Type':contentTypes[local.split('.').at(-1)] || 'application/octet-stream'});
        response.end(data);
      } catch { response.writeHead(404).end(); }
    });
    await new Promise((res,rej) => {
      server.once('error',rej);
      server.listen(0,'127.0.0.1',res);
    });
  return server;
}
test('built offline demo: subpath assets, interactive chart provenance, narrow layout, no live traffic', {timeout:90_000}, async () => {
  const executablePath = chromePath();
  const out = await mkdtemp(resolve(tmpdir(),'aviation-static-e2e-'));
  const pageErrors = [], requests = [], apiAttempts = [], badResponses = [];
  let browser, server;
  try {
    server = await builtSite(out,true);
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({executablePath,timeout:15_000,headless:true,args:['--no-sandbox']});
    const context = await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.split('/').includes('api') || url.origin !== origin) {
        apiAttempts.push(url.href);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on('request',request=>requests.push(new URL(request.url()).pathname));
    page.on('response',response=>{if (response.status()>=400) badResponses.push(response.url());});
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.goto(origin+base,{waitUntil:'domcontentloaded',timeout:12_000});
    await page.locator('#chart > *').first().waitFor({state:'visible'});
    assert.ok(!requests.includes(base+'demo/climate.json'),'climate data loads only when opened');
    await page.locator('#climate-panel summary').click();
    await page.locator('#climate-content tbody tr').first().waitFor({state:'visible'});
    assert.equal(await page.locator('#climate-content tbody tr').count(),60);
    assert.match(await page.locator('#climate-content tbody tr').first().innerText(),/2024-12\s+38\.16/);
    await page.locator('#bts-panel summary').click();
    await page.locator('#bts-content tbody tr').first().waitFor({state:'visible'});
    assert.equal(await page.locator('#bts-content tbody tr').count(),24);
    await page.locator('#archive-panel summary').click();
    assert.match(await page.locator('#archive-status').innerText(),/one frozen inventory edition/);
    await page.locator('button[data-view="chain"]').click();
    const graphic = page.locator('.graph-chart svg');
    await graphic.waitFor({state:'visible'});
    await graphic.scrollIntoViewIfNeeded();
    const points = await graphic.locator('path[stroke]:not([stroke="none"])').evaluateAll(paths => paths.flatMap(path => {
      const matrix = path.getScreenCTM();
      return matrix && path.getTotalLength() > 20
        ? [.33,.5,.67].map(t=>path.getPointAtLength(path.getTotalLength()*t).matrixTransform(matrix)).map(({x,y})=>({x,y}))
        : [];
    }));
    assert.ok(points.length,'ECharts rendered clickable SVG link candidates');
    let focused = false;
    for (const {x,y} of points) {
      await page.mouse.click(x,y);
      focused = await page.evaluate(()=>document.activeElement?.id==='chain-provenance-card');
      if (focused) break;
    }
    assert.ok(focused,'an actual chart relationship click focuses its provenance card');
    assert.match(await page.locator('#chain-detail h3').textContent(),/→/);
    const sourceCard = page.locator('#chain-provenance-card');
    assert.ok((await sourceCard.innerText()).trim().length>20);
    await page.setViewportSize({width:320,height:700});
    await page.locator('button[data-view="research"]').click();
    await page.locator('#mode-replay').waitFor({state:'visible'});
    assert.equal(await page.locator('#research').isVisible(),false);
    await page.locator('#mode-agent').click();
    await page.locator('#research').waitFor({state:'visible'});
    assert.equal(await page.locator('#ask').isDisabled(),true);
    await page.locator('#question').fill('Should never leave the offline preview.');
    await page.locator('#research').dispatchEvent('submit',{cancelable:true,bubbles:true});
    await page.locator('#mode-replay').click();
    await page.locator('button[data-replay="compare"]').click();
    await page.locator('#result').waitFor({state:'visible'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no full-page horizontal overflow at 320px');
    assert.ok(requests.includes(base+'demo/coverage.json'));
    assert.equal(requests.filter(path=>path===base+'demo/climate.json').length,1);
    assert.equal(requests.filter(path=>path===base+'demo/bts-demand.json').length,1);
    assert.ok(requests.includes(base+'demo/value-chain.json'));
    assert.ok(requests.some(path=>path.startsWith(base+'assets/')&&path.endsWith('.js')));
    assert.ok(requests.some(path=>path.startsWith(base+'assets/')&&path.endsWith('.css')));
    assert.deepEqual(apiAttempts,[]);
    assert.deepEqual(badResponses,[]);
    assert.deepEqual(pageErrors,[]);
  } finally {
    try { await browser?.close(); }
    finally {
      if (server) {
        server.closeAllConnections();
        await new Promise(res=>server.close(res));
      }
      await rm(out,{recursive:true,force:true});
    }
  }
});

test('self-hosted view: only compares selected verified editions and downloads the labeled result', {timeout:90_000}, async () => {
  const out = await mkdtemp(resolve(tmpdir(),'aviation-archive-e2e-'));
  let browser, server;
  const edition=(hex,year)=>({snapshot_id:'oa-'+hex.repeat(64),sha256:hex.repeat(64),acquired_at:year+'-01-01T00:00:00Z',
    source_url:'https://ourairports.com/data/airports.csv',countries:2});
  const before=edition('a',2023),after=edition('b',2024);
  const diffs=['listed_sites','scheduled_sites','iata_coded_sites','scheduled_share_pct'].map((metric,i)=>({
    country:'CA',metric,key:'CA.'+metric,before:i===0?0:10,after:12,delta:i===0?12:2,delta_pct:i===0?null:20,
    direction:'up',relative_status:i===0?'zero_baseline':'available',
  }));
  const calls = [], errors=[];
  try {
    server = await builtSite(out,false);
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser=await chromium.launch({executablePath:chromePath(),headless:true,timeout:15000,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/api/**', route=>{
      const url=new URL(route.request().url());
      calls.push(url.href);
      const payload=url.pathname.endsWith('/diff')?{domain:'coverage',before,after,diffs}
        :url.pathname.endsWith('/archive')?{enabled:true,limit:15,editions:[after,before]}:{status:'ok',agentConfigured:false};
      return route.fulfill({status:200,json:payload});
    });
    await page.goto(origin+base,{waitUntil:'domcontentloaded'});
    assert.equal(calls.filter(url=>url.includes('/api/archive')).length,0);
    await page.locator('#archive-panel summary').click();
    await page.locator('#archive-before').waitFor({state:'visible'});
    assert.equal(await page.locator('#archive-before').inputValue(),before.snapshot_id);
    await page.locator('#archive-compare').click();
    await page.locator('#archive-results table').waitFor({state:'visible'});
    assert.match(await page.locator('#archive-results tbody').innerText(),/Undefined: zero baseline/);
    assert.equal(calls.filter(url=>url.includes('/api/archive/diff')).length,1);
    const latest = new URL(calls.find(url=>url.includes('/api/archive/diff')));
    assert.equal(latest.searchParams.get('before'),before.snapshot_id);
    assert.equal(latest.searchParams.get('after'),after.snapshot_id);
    assert.equal(latest.searchParams.get('country'),'CA');
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#archive-results').getByRole('button',{name:'JSON',exact:true}).click()]);
    const json=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(json.before.sha256,before.sha256);
    assert.equal(json.diffs[0].delta_pct,null);
    await page.locator('#archive-before').selectOption(after.snapshot_id);
    await page.locator('#archive-compare').click();
    assert.match(await page.locator('#archive-status').innerText(),/two distinct editions/);
    assert.equal(calls.filter(url=>url.includes('/api/archive/diff')).length,1);
    assert.deepEqual(errors,[]);
  } finally {
    try { await browser?.close(); }
    finally {
      if(server){server.closeAllConnections();await new Promise(done=>server.close(done));}
      await rm(out,{recursive:true,force:true});
    }
  }
});
