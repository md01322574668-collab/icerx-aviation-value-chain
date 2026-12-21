// Run against a fresh installation of the actual local archive, not the source entrypoint.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

if (!process.env.AVIATION_MCP_INSTALL) throw Error('Set AVIATION_MCP_INSTALL to the fresh installed package directory');
const root = resolve(process.env.AVIATION_MCP_INSTALL,'node_modules/@icerx/aviation-mcp');
const installed = resolve(root,'src/mcp-cli.mjs');
const climateFixture = JSON.parse(await readFile(resolve(root,'data/climate.json'),'utf8'));
const snapshot = JSON.parse(await readFile(resolve(root,'data/coverage.json'),'utf8'));

test('installed MCP tarball: no-network offline, service detection and accurate provenance', {timeout:20000}, async () => {
  const requests = [];
  const service = createServer((req,res) => {
    requests.push(req.url);
    res.setHeader('content-type','application/json');
    if (req.url==='/healthz') return res.end(JSON.stringify({status:'ok'}));
    const row = snapshot.countries.find(r=>r.country==='CA');
    res.end(JSON.stringify({...snapshot, mode:'cache', countries:[row], missing_countries:['AA']}));
  }).listen(0,'127.0.0.1');
  await once(service,'listening');
  const origin = 'http://127.0.0.1:' + service.address().port;
  async function run(args, expected) {
    const transport = new StdioClientTransport({command:process.execPath,args:[installed,...args]});
    const client = new Client({name:'installed-tarball-check',version:'1.0.0'});
    try {
      await client.connect(transport);
      const {tools} = await client.listTools();
      assert.ok(tools.some(entry=>entry.name==='country_coverage'));
      const output = await client.callTool({name:'country_coverage',arguments:{countries:['CA','AA']}});
      assert.equal(output.isError,undefined);
      assert.equal(output.structuredContent.result.provenance.mode,expected);
      assert.equal(output.structuredContent.result.provenance.sha256,snapshot.source.sha256);
      assert.equal(output.structuredContent.result.countries[0].country,'CA');
      assert.deepEqual(output.structuredContent.result.missing_countries,['AA']);
      if (expected==='offline_cache') {
        const climate = await client.readResource({uri:'icerx://climate/contiguous-us-mean-temperature'});
        const published = JSON.parse(climate.contents[0].text);
        assert.equal(published.status,'available');
        assert.equal(published.mode,'frozen_demo');
        assert.equal(published.source,climateFixture.source_url);
        assert.equal(published.sha256,climateFixture.sha256);
        assert.equal(published.series.length,60);
        assert.deepEqual(published.series,climateFixture.series);
      }
    } finally {
      await client.close();
    }
  }
  try {
    await run(['--offline','--data-url='+origin],'offline_cache');
    assert.deepEqual(requests,[]);
    await run(['--data-url='+origin],'cache');
    assert.equal(requests[0],'/healthz');
    assert.match(requests[1],/^\/v1\/countries\?/);
  } finally {
    service.closeAllConnections();
    await new Promise(r=>service.close(r));
  }
  await run(['--data-url='+origin],'offline_cache');
});
