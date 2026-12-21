import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCoverage, parseGraph, parseEconomics, parseAgentResult, markdownReport, safeLink, sortRows, readEvents,
} from '../.test-build/contracts.js';

async function asset(name) {
  return JSON.parse(await readFile(new URL('../public/demo/' + name, import.meta.url), 'utf8'));
}
test('validated real bundled coverage exposes national aggregates and full-source audit', async () => {
  const snapshot = parseCoverage(await asset('coverage.json'));
  assert.equal(snapshot.countries.length, 16);
  const ca = snapshot.countries.find(r => r.country === 'CA');
  assert(ca && ca.listed_sites >= ca.scheduled_sites);
  assert(!('latitude' in ca));
  assert(snapshot.audit.total_rows >= snapshot.audit.included);
  assert.match(snapshot.source.sha256, /^[a-f\d]{64}$/);
  assert.deepEqual(sortRows(snapshot.countries, 'listed_sites').map(r => r.listed_sites),
    snapshot.countries.map(r => r.listed_sites).sort((a,b) => b - a));
});
test('refuses malformed or duplicate coverage and missing audit fields', async () => {
  const baseline = await asset('coverage.json');
  let doc = structuredClone(baseline);
  doc.countries[0].scheduled_sites = Infinity;
  assert.throws(() => parseCoverage(doc), /coverage_row/);
  doc = structuredClone(baseline);
  doc.countries.push(doc.countries[0]);
  assert.throws(() => parseCoverage(doc), /coverage_row/);
  doc = structuredClone(baseline);
  delete doc.audit.total_rows;
  assert.throws(() => parseCoverage(doc), /coverage_contract/);
});
test('canonical graph has seven nodes and only qualitative relationships', async () => {
  const baseline = await asset('value-chain.json');
  const graph = parseGraph(baseline);
  assert.equal(graph.nodes.length, 7);
  assert(graph.edges.length > 0);
  assert(graph.edges.every(edge => !('weight' in edge) && !('amount' in edge)));
  baseline.edges[0].target = 'not-a-real-stage';
  assert.throws(() => parseGraph(baseline), /graph_edge/);
});
test('links allow HTTPS only and forbid userinfo', () => {
  assert.equal(safeLink('javascript:alert(9)'), undefined);
  assert.equal(safeLink('https://mylogin:secret@example.com/a'), undefined);
  assert.equal(safeLink('http://example.com/'), undefined);
  assert.equal(safeLink('https://ourairports.com/data/'), 'https://ourairports.com/data/');
});
test('agent result is never confused with static replay', () => {
  const report = parseAgentResult({mode:'agent',answer:'Checked. [1]',evidence:[{
    title:'OurAirports',url:'https://ourairports.com/data/',details:'National aggregates',
  }]}, 'question');
  assert.equal(report.mode, 'agent');
  assert(!markdownReport(report).includes('No-key replay'));
  assert(markdownReport({...report,mode:'replay'}).includes('No-key replay (deterministic; not AI)'));
  assert.throws(() => parseAgentResult({...report,mode:'replay'}, 'question'), /bad_event/);
  assert.throws(() => parseAgentResult({...report,evidence:[{title:'Bad',url:'javascript:bad()'}]}, 'question'), /bad_event/);
});
function stream(value, chunks) {
  const encoder = new TextEncoder();
  const data = encoder.encode(value);
  return new ReadableStream({
    start(controller) {
      for(let offset=0; offset<data.length; offset+=chunks) controller.enqueue(data.slice(offset,offset+chunks));
      controller.close();
    },
  });
}
test('reads streaming stage and result frames across arbitrarily split UTF-8 and CRLF', async () => {
  const signal = ': comment\r\n\r\nevent: stage\r\ndata: {"stage":"planning","message":"研究"}\r\n\r\n' +
    'event: result\ndata: {"answer":"完成",\ndata: "evidence":[],"mode":"agent"}\n\n';
  for (const chunk of [1, 2, 9, 300]) {
    const results=[];
    for await (const e of readEvents(stream(signal, chunk))) results.push(e);
    assert.deepEqual(results, [
      {event:'stage',payload:{stage:'planning',message:'研究'}},
      {event:'result',payload:{answer:'完成',evidence:[],mode:'agent'}},
    ]);
  }
});
test('decodes error frames and does not treat incomplete stream tails as results', async () => {
  const results=[];
  for await (const e of readEvents(stream('event: error\ndata: {"error":{"code":"timeout"}}\n\nevent: result\ndata: {"answer":"unfinished"}',3))) results.push(e);
  assert.deepEqual(results, [{event:'error',payload:{error:{code:'timeout'}}}]);
});

test('frozen Sankey is labeled non-observed and baseline flows exactly balance', async () => {
  const input=await asset('economics.json');
  const run=parseEconomics(input);
  assert.equal(run.provenance.source_mode, 'illustrative_example');
  assert.equal(run.provenance.observed, false);
  assert.equal(run.links.reduce((n,l)=>n+l.value,0),run.unit_revenue);
  assert.equal(run.nodes.length,8);
  assert.equal(run.allocation.length,7);
  for(const modify of [
    d=>d.provenance.observed=true,
    d=>d.links[0].value=-1,
    d=>d.allocation[0].share_bp++,
    d=>d.provenance.limitations=[],
  ]) {
    const changed=structuredClone(input);modify(changed);
    assert.throws(()=>parseEconomics(changed),/economics_/);
  }
});
test('v4 research stream carries separate evidence, delta, and completion frames', async () => {
 const event=(name,payload)=>'event: '+name+'\ndata: '+JSON.stringify(payload)+'\n\n';
 const mock=event('stage',{stage:'fetching_snapshot'})+
   event('snapshot',{evidence:[{title:'OurAirports',url:'https://ourairports.com/data/'}]})+
   event('delta',{text:'Evidence first: 中文'})+
   event('done',{answer:'Final.',mode:'agent',evidence:[{title:'OurAirports',url:'https://ourairports.com/data/'}]});
 const frames=[];
 for await (const frame of readEvents(stream(mock,2))) frames.push(frame);
 assert.deepEqual(frames.map(f=>f.event),['stage','snapshot','delta','done']);
 assert.equal(parseAgentResult(frames[3].payload,'question').mode,'agent');
});

test('Markdown export keeps model HTML and unsafe links literal but preserves verified HTTPS evidence', () => {
  const md=markdownReport({mode:'agent',question:'<script>alert(1)</script>',
    answer:'[click](javascript:alert(2))\n<img src=x onerror=alert(3)>\n# injected heading',
    evidence:[
      {title:'Evidence <em>first</em>',url:'https://ourairports.com/data/'},
      {title:'Invalid link',url:'javascript:alert(4)'},
    ],
  });
  assert(!md.includes('<script'));
  assert(!md.includes('<img'));
  assert(!md.includes('javascript:'));
  assert(!md.includes('\n# injected heading'));
  assert(md.includes('&lt;img'));
  assert(md.includes('<https://ourairports.com/data/>'));
});
