import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseClimate, parseComparison, parseDemand, parseEditions } from '../.test-build/data-context.js';

const artifact=JSON.parse(await readFile(new URL('../public/demo/climate.json',import.meta.url),'utf8'));
const ed=(letter,year)=>({
  snapshot_id:'oa-'+letter.repeat(64), sha256:letter.repeat(64), acquired_at:year+'-01-01T00:00:00Z',
  source_url:'https://ourairports.com/data/airports.csv',countries:2,
});
const before=ed('a',2023),after=ed('b',2024);
const metrics=['listed_sites','scheduled_sites','iata_coded_sites','scheduled_share_pct'];
const diffs=metrics.map((metric,i)=>({
  key:'CA.'+metric, country:'CA', metric, before:i===0?0:20,after:22,delta:i===0?22:2,
  delta_pct:i===0?null:10,direction:'up',relative_status:i===0?'zero_baseline':'available',
}));
const doc={domain:'coverage',before,after,diffs};
test('frozen NOAA context is exactly 60 ordered source points; rejects misleading scope or invalid data',()=>{
  assert.deepEqual(parseClimate(artifact).series.at(-1),{month:'2024-12',value:38.16});
  assert.throws(()=>parseClimate({...artifact,mode:'live'}),/climate_contract/);
  assert.throws(()=>parseClimate({...artifact,source_url:'https://example.org/source.json'}),/climate_contract/);
  assert.throws(()=>parseClimate({...artifact,series:artifact.series.toReversed()}),/climate_month/);
  assert.throws(()=>parseClimate({...artifact,series:artifact.series.slice(1)}),/climate_contract/);
});
test('archive list binds fingerprints and rejects duplicates and unrelated origins',()=>{
  assert.equal(parseEditions({enabled:true,editions:[after,before]}).editions[1].snapshot_id,before.snapshot_id);
  assert.throws(()=>parseEditions({enabled:true,editions:[after,after]}),/duplicate/);
  assert.throws(()=>parseEditions({enabled:false,editions:[before]}),/archive_index/);
  assert.throws(()=>parseEditions({enabled:true,editions:[{...before,source_url:'https://example.org'}]}),/archive_edition/);
});
test('coverage comparison rejects false baseline percentages, substitutions and reversed pair',()=>{
  const parse = x=>parseComparison(x,before.snapshot_id,after.snapshot_id,'CA');
  assert.equal(parse(doc).diffs[0].delta_pct,null);
  assert.throws(()=>parse({...doc,after:{...after,acquired_at:before.acquired_at}}),/archive_pair/);
  assert.throws(()=>parse({...doc,domain:'economics'}),/archive_diff/);
  assert.throws(()=>parse({...doc,diffs:[{...diffs[0],delta_pct:0},...diffs.slice(1)]}),/archive_diff_state/);
  assert.throws(()=>parse({...doc,diffs:[{...diffs[0],direction:'down'},...diffs.slice(1)]}),/archive_diff_direction/);
});

test('BTS demand retains independent categories and rejects missing data or changed scope',async()=>{
  const raw=JSON.parse(await readFile(new URL('../public/demo/bts-demand.json',import.meta.url),'utf8'));
  const data=parseDemand(raw);
  assert.equal(data.rows.length,24);
  assert.deepEqual(data.rows.at(-1),{month:'2025-12',total:81187000,domestic:69889000,international:11298000});
  assert.throws(()=>parseDemand({...raw,scope:{...raw.scope,seasonally_adjusted:true}}),/demand_contract/);
  assert.throws(()=>parseDemand({...raw,rows:raw.rows.slice(1)}),/demand_contract/);
  assert.throws(()=>parseDemand({...raw,rows:[{...raw.rows[0],international:1},...raw.rows.slice(1)]}),/demand_row/);
});
