import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const source = {
  url:'https://davidmegginson.github.io/ourairports-data/airports.csv',
  acquired_at:'2026-12-20T00:00:00Z', sha256:'a'.repeat(64),
};
const status = {
  mode:'cache', source,
  audit:{total_rows:10, included:10, closed:0, invalid_country:0, invalid_identifier:0,
    unknown_type:0, duplicate_identifier:0},
  countries:[{country:'CA', listed_sites:10, scheduled_sites:2, iata_coded_sites:2,
    scheduled_share_pct:20, scheduled_status_missing:1, invalid_iata_codes:1,
    by_type:{small_airport:10}}],
  missing_countries:['AA'],
};

test('MCP stdio starts as a child process without credentials and exposes only national research tools', async (t) => {
  const requests = [];
  const api = createServer((req,res) => {
    requests.push(req.url);
    res.writeHead(200, {'content-type':'application/json'});
    res.end(JSON.stringify(status));
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => { api.closeAllConnections(); api.close(); });
  const base = 'http://127.0.0.1:' + api.address().port;
  const transport = new StdioClientTransport({
    command:process.execPath, args:[fileURLToPath(new URL('../src/mcp-server.mjs', import.meta.url))],
    env:{AVIATION_DATA_BASE_URL:base},
  });
  const client = new Client({name:'icerx-test-client', version:'1.0.0'});
  t.after(() => client.close());
  await client.connect(transport);
  const {tools} = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(),
    ['country_coverage','coverage_methodology','edition_availability']);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
  }
  const result = await client.callTool({name:'country_coverage', arguments:{countries:['CA','AA']}});
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.result.countries[0].country, 'CA');
  assert.deepEqual(result.structuredContent.result.missing_countries, ['AA']);
  assert.equal(result.structuredContent.evidence[0].url, source.url);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  const methodology = await client.callTool({name:'coverage_methodology', arguments:{}});
  assert.match(methodology.structuredContent.result.units, /percentage points/);
  const editions = await client.callTool({name:'edition_availability', arguments:{}});
  assert.equal(editions.structuredContent.result.status, 'not_supported');

  const bad = await client.callTool({name:'country_coverage',
    arguments:{countries:['CA'], url:'https://example.org'}});
  assert.equal(bad.isError, true);
  assert.equal(requests.length, 1);
  const endpoint = new URL(requests[0], base);
  assert.equal(endpoint.pathname, '/v1/countries');
  assert.deepEqual(endpoint.searchParams.getAll('country'), ['CA','AA']);
});
