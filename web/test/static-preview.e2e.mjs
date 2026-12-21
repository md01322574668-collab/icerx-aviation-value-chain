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

test('built offline demo: subpath assets, interactive chart provenance, narrow layout, no live traffic', {timeout:90_000}, async () => {
  const executablePath = chromePath();
  const out = await mkdtemp(resolve(tmpdir(),'aviation-static-e2e-'));
  const pageErrors = [], requests = [], apiAttempts = [], badResponses = [];
  let browser, server;
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js','build','--outDir',out], {
      cwd:root, env:{...process.env,VITE_STATIC_PREVIEW:'1',VITE_BASE_PATH:base},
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
