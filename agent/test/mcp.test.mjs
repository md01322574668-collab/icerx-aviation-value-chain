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

test('MCP stdio starts as a child process without credentials and preserves the national research tools alongside the explicit scenarios', async (t) => {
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
    ['country_coverage','coverage_methodology','edition_availability','fuel_cost_sensitivity','unit_economics']);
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

const explicit = {
  currency:'USD',unit_revenue:1000,fuel_shock_bp:2000,fuel_bp:2000,
  aircraft_finance_bp:1000,infrastructure_bp:1000,maintenance_bp:1000,distribution_bp:1000,carrier_ops_bp:3000,
};
const costs = ['fuel','aircraft_finance','infrastructure','maintenance','distribution','carrier_ops','residual_margin'];
const parts = [200,100,100,100,100,300,100];
const commercialResponse = () => ({
  schema_version:'1',scenario:'aggregate_cost_sensitivity',currency:'USD',unit_revenue:1000,
  provenance:{source_mode:'operator_assumptions',observed:false},
  allocation:costs.map((id,i)=>({id,share_bp:parts[i]*10,baseline_value:parts[i],
    stressed_value:parts[i]+(i===0?40:i===6?-40:0)})),
  sensitivity:{fuel_shock_bp:2000,additional_cost:40,baseline_margin:100,stressed_margin:60},
});
const latest='icerx://snapshots/latest';
const climate='icerx://climate/contiguous-us-mean-temperature';

async function child(t, handler) {
  const api = createServer(handler);
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>{api.closeAllConnections();api.close()});
  const client = new Client({name:'icerx-mcp-contract-tests',version:'1.0.0'});
  t.after(()=>client.close());
  await client.connect(new StdioClientTransport({
    command:process.execPath,args:[fileURLToPath(new URL('../src/mcp-server.mjs',import.meta.url))],
    env:{AVIATION_DATA_BASE_URL:'http://127.0.0.1:'+api.address().port},
  }));
  return client;
}

function fixtureJson(res,payload) {
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify(payload));
}

test('MCP explicit commercial tools share validated calculation and reject route parameters and invalid cents', async (t) => {
  const requests = [];
  let response = commercialResponse();
  const client = await child(t,(req,res)=>{
    requests.push(req.url);
    fixtureJson(res,response);
  });
  for (const name of ['unit_economics','fuel_cost_sensitivity']) {
    const out = await client.callTool({name,arguments:explicit});
    assert.equal(out.isError,undefined);
    assert.equal(out.structuredContent.result.sensitivity.stressed_margin,60);
    assert.equal(out.structuredContent.result.observed,false);
    assert.match(out.structuredContent.evidence[0].title,/not observations/);
  }
  assert.equal(requests.length,2);
  for (const url of requests) {
    const called = new URL(url,'https://unused.example');
    assert.equal(called.pathname,'/v1/scenarios/economics');
    assert.deepEqual(Object.fromEntries(called.searchParams),Object.fromEntries(Object.entries(explicit).map(([k,v])=>[k,String(v)])));
  }
  for (const args of [{...explicit,aircraft_type:'test'}, {...explicit,fuel_bp:9999},
    {...explicit,unit_revenue:100.125}, {...explicit,currency:'GBP'}]) {
    const bad = await client.callTool({name:'fuel_cost_sensitivity',arguments:args});
    assert.equal(bad.isError,true);
  }
  assert.equal(requests.length,2);
  response = commercialResponse();
  response.allocation[0].stressed_value += .01;
  const mismatch = await client.callTool({name:'fuel_cost_sensitivity',arguments:explicit});
  assert.equal(mismatch.isError,true);
  assert.doesNotMatch(JSON.stringify(mismatch),/"stressed_margin":60/);
});

test('latest edition MCP resource distinguishes available, empty, disabled, and corrupt index', async (t) => {
  const edition = {snapshot_id:'oa-'+source.sha256, source_url:source.url,sha256:source.sha256,
    acquired_at:source.acquired_at,countries:150, raw:'should not leak'};
  let payload = {enabled:true,limit:1,editions:[edition]};
  const requests = [];
  const client = await child(t,(req,res)=>{
    requests.push(req.url);
    fixtureJson(res,payload);
  });
  const listed = await client.listResources();
  assert.deepEqual(listed.resources.map((x)=>x.uri).sort(),[climate,latest]);
  async function get() {
    const received=await client.readResource({uri:latest},{cacheMode:'bypass'});
    assert.equal(received.contents[0].mimeType,'application/json');
    assert.equal(received.contents[0].uri,latest);
    assert.doesNotMatch(received.contents[0].text,/should not leak|github\.io/);
    return JSON.parse(received.contents[0].text);
  }
  assert.deepEqual((await get()).edition,{snapshot_id:edition.snapshot_id,sha256:edition.sha256,
    acquired_at:'2026-12-20T00:00:00.000Z',country_count:150,source:'https://ourairports.com/data/'});
  payload={enabled:true,limit:1,editions:[]};
  assert.deepEqual(await get(),{status:'empty',enabled:true,edition:null});
  payload={enabled:false,limit:1,editions:[]};
  assert.deepEqual(await get(),{status:'disabled',enabled:false,edition:null});
  payload={enabled:true,limit:1,editions:[{...edition,snapshot_id:'oa-unknown'}]};
  assert.deepEqual(await get(),{status:'unavailable',enabled:null,edition:null});
  assert.ok(requests.length===4 && requests.every((v)=>v==='/v1/snapshots?limit=1'));
});

test('regional monthly climate resource accepts only fixed NOAA historical context values', async (t) => {
  const requests=[];
  const data={region:'contiguous_us',indicator:'mean_temperature',unit:'°F',
    source_url:'https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series/110/tavg/1/0/1991-2024.json',
    methodology_url:'https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc%3AC00005',
    acquired_at:source.acquired_at,sha256:source.sha256,mode:'live',start_year:2020,end_year:2024,
    coverage_start_year:1991,coverage_end_year:2024,notice:'untrusted backend label',
    series:Array.from({length:60},(_,i)=>({month:`${2020+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`,value:49})),
  };
  const client=await child(t,(req,res)=>{requests.push(req.url);fixtureJson(res,data)});
  const valid=await client.readResource({uri:climate},{cacheMode:'bypass'});
  assert.doesNotMatch(valid.contents[0].text,/untrusted backend label/);
  const history=JSON.parse(valid.contents[0].text);
  assert.equal(history.status,'available');
  assert.equal(history.series.length,60);
  assert.equal(history.series[0].month,'2020-01');
  data.series[1].month='2020-01'; // duplicate months must not be synthesized or omitted
  const invalid=await client.readResource({uri:climate},{cacheMode:'bypass'});
  assert.deepEqual(JSON.parse(invalid.contents[0].text),{status:'unavailable',series:[]});
  assert.ok(requests.length===2 && requests.every((v)=>v===
    '/v1/climate/monthly?region=contiguous_us&indicator=mean_temperature&start_year=2020&end_year=2024'));
});
