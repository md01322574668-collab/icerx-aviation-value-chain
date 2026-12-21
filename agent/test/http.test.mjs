import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createHttpServer } from '../src/http.mjs';

async function fixture(t, engine, overrides = {}) {
  const server = createHttpServer({engine, ...overrides});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base,
    chat: (question, headers = {}) => fetch(base+'/api/chat', {
      method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: JSON.stringify({question}),
    }),
  };
}

test('reports model configuration and rejects chat honestly when off', async (t) => {
  const {base, chat} = await fixture(t, {available: false});
  const health = await fetch(base+'/api/health');
  assert.deepEqual(await health.json(), {status: 'ok', agentConfigured: false});
  const response = await chat('Canada?');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'model_not_configured');
});

test('delivers model answer and strips untrusted evidence links and fields', async (t) => {
  const {chat} = await fixture(t, {available: true, ask: async (question) => {
    assert.equal(question, 'Canada?');
    return {answer: 'Coverage, not passenger counts.', evidence: [
      {title: 'Data', url:'https://ourairports.com/data/', secret: 'ignored', details:{mode:'cache', editionSha256:'a'.repeat(64), countries:['CA'], missingCountries:['AA']}},
      {title: 'Injected', url: 'https://github.com/unknown/unknown'},
      {title: 'Injected', url: 'javascript:alert(1)'},
    ]};
  }});
  const response = await chat('  Canada? ');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {answer: 'Coverage, not passenger counts.',
    mode:'agent', evidence:[{title:'Data',url:'https://ourairports.com/data/',details:'Mode: cache · Edition SHA-256: ' + 'a'.repeat(64) + ' · Coverage: CA · Missing: AA'}]});
});

test('rejects cross-origin, large questions, malformed JSON and extra fields', async (t) => {
  const {base, chat} = await fixture(t, {available: true, ask: () => { throw new Error('must not be called'); }});
  assert.equal((await chat('Hi', {origin: 'https://other.example'})).status, 403);
  assert.equal((await chat('x'.repeat(10000))).status, 413);
  assert.equal((await chat('x'.repeat(1001))).status, 400);
  for (const body of ['[', '{"question":"a","url":"https://other.example"}']) {
    assert.equal((await fetch(base+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body})).status,400);
  }
  assert.equal((await fetch(base+'/api/chat',{method:'POST',body:'question'})).status,415);
});

test('aborts a slow request, never reveals provider error text and frees its slot', async (t) => {
  let sawSignal = false;
  const {chat} = await fixture(t, {available: true, ask: async (question, {signal}) => {
    if (question === 'bad') throw new Error('secret upstream diagnostic');
    return new Promise((_, reject) => signal.addEventListener('abort', () => {
      sawSignal = true;
      reject(new Error('private cancellation detail'));
    }, {once:true}));
  }}, {timeoutMs: 25, maxActive: 1});
  const response = await chat('slow');
  assert.equal(response.status, 504);
  assert.equal(sawSignal, true);
  const failing = await chat('bad');
  assert.equal(failing.status, 502);
  assert.doesNotMatch(await failing.text(), /secret/);
});

function parseEvents(raw) {
  return raw.trim().split('\n\n').filter((block) => !block.startsWith(':')).map((block) => {
    const [event, data] = block.split('\n');
    return [event.slice(7), JSON.parse(data.slice(6))];
  });
}

function streamFrom(base, question, options = {}) {
  return fetch(base + '/api/chat/stream', {
    method: 'POST', headers: {'content-type': 'application/json', ...options.headers},
    body: JSON.stringify({question}), signal: options.signal,
  });
}

test('SSE streams real named milestones before a compatible result without exposing prompts', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const value = {answer: 'Inventory only.', evidence: [{title: 'Data', url: 'https://ourairports.com/data/'}]};
  const {base, chat} = await fixture(t, {available: true, ask: async (_question, {onProgress}) => {
    onProgress?.('tool:country_coverage', 'provider secret');
    onProgress?.('private thoughts');
    onProgress?.('review');
    await gate;
    return value;
  }});
  const response = await streamFrom(base, 'Compare Canada and France');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = decoder.decode((await reader.read()).value, {stream:true});
  assert.match(raw, /"stage":"planning"/);
  assert.doesNotMatch(raw, /event: result/);
  release();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    raw += decoder.decode(next.value, {stream:true});
  }
  raw += decoder.decode();
  assert.doesNotMatch(raw, /secret|private thoughts|Compare Canada/);
  const events = parseEvents(raw);
  assert.deepEqual(events.filter(([type]) => type === 'stage').map(([, item]) => item.stage),
    ['planning', 'tool:country_coverage', 'review', 'finalizing']);
  assert.deepEqual(events.at(-1), ['result', await (await chat('Compare Canada and France')).json()]);
});

test('SSE rejection before stream is JSON; after headers failures use one terminal error event', async (t) => {
  const {base} = await fixture(t, {available:true, ask: async () => {
    throw new Error('internal diagnostic that must not leak');
  }});
  for (const [question, options, status, code] of [
    ['hi', {headers:{origin:'https://evil.example'}}, 403, 'origin_not_allowed'],
    ['', {}, 400, 'invalid_question'],
  ]) {
    const response = await streamFrom(base, question, options);
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
  const response = await streamFrom(base, 'Valid question');
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.doesNotMatch(body, /internal diagnostic/);
  const events = parseEvents(body);
  assert.deepEqual(events.map(([type]) => type), ['stage', 'error']);
  assert.equal(events.at(-1)[1].error.code, 'upstream_unavailable');
});

test('SSE disconnect propagates abort and preserves shared active slot limits', async (t) => {
  let aborted;
  let started;
  const stopped = new Promise((resolve) => { aborted = resolve; });
  const working = new Promise((resolve) => { started = resolve; });
  const {base, chat} = await fixture(t, {available:true, ask: async (question, {signal}) => {
    if (question === 'valid') return {answer:'ok', evidence:[]};
    started();
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted(); reject(new Error('cancelled')); }, {once:true});
    });
  }}, {maxActive:1, timeoutMs:5000});
  const controller = new AbortController();
  const first = await streamFrom(base, 'hold', {signal:controller.signal});
  assert.equal(first.status, 200);
  await working;
  const busy = await chat('valid');
  assert.equal(busy.status, 429);
  controller.abort();
  await stopped;
  const okay = await chat('valid');
  assert.equal(okay.status, 200);
});

test('SSE deadline uses terminal timeout, not upstream diagnostics or empty result', async (t) => {
  const {base} = await fixture(t, {available:true, ask: (_question, {signal}) =>
    new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancel')), {once:true}))
  }, {timeoutMs:35});
  const response = await streamFrom(base, 'valid');
  const events = parseEvents(await response.text());
  assert.deepEqual(events.map(([type]) => type), ['stage', 'error']);
  assert.equal(events[1][1].error.code, 'timeout');
});

function researchFrom(base, payload) {
  return fetch(base+'/api/research/stream',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
}

test('research streaming emits only sanitized stages until evidence and review are complete', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const {base} = await fixture(t,{available:true,ask:async (_question,{onProgress}) => {
    onProgress('tool:country_coverage');
    onProgress('secret raw draft');
    onProgress('review');
    await gate;
    return {answer:'Measured title? No; inventory records only. '.repeat(20), evidence:[{
      title:'Results',url:'https://ourairports.com/data/',
      details:{editionSha256:'a'.repeat(64),mode:'live',countries:['CA']},
    }]};
  }});
  const response = await researchFrom(base,{mode:'live',question:'Canada?'});
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = decoder.decode((await reader.read()).value,{stream:true});
  assert.match(raw, /stage/);
  assert.doesNotMatch(raw, /event: (snapshot|delta|done)|raw draft|Measured/);
  release();
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    raw += decoder.decode(next.value,{stream:true});
  }
  raw += decoder.decode();
  assert.doesNotMatch(raw,/secret raw draft/);
  const events = parseEvents(raw);
  assert.deepEqual(events.filter(([event])=>event==='stage').map(([,body])=>body.stage),
    ['planning','fetching_snapshot','auditing_provenance','synthesizing']);
  assert.ok(events.findIndex(([event])=>event==='snapshot') < events.findIndex(([event])=>event==='delta'));
  const snapshot = events.find(([event])=>event==='snapshot')[1];
  assert.equal(snapshot.snapshots[0].hash,'a'.repeat(64));
  const done = events.at(-1);
  assert.equal(done[0],'done');
  assert.equal(done[1].answer,events.filter(([event])=>event==='delta').map(([,body])=>body.text).join(''));
  assert.equal(done[1].mode,'agent');
});

test('only explicit fixed replay works without a configured model; it carries frozen actual evidence', async (t) => {
  const {base} = await fixture(t,{available:false,ask:async () => assert.fail('No model call in replay')});
  const missing = await researchFrom(base,{mode:'live',question:'Canada?'});
  assert.equal(missing.status,503);
  assert.equal((await missing.json()).error.code,'model_not_configured');
  for (const bad of [{question:'anything'}, {mode:'replay',replayId:'other'},
    {mode:'replay',replayId:'country-coverage',question:'invent something'}]) {
    assert.equal((await researchFrom(base,bad)).status,400);
  }
  const response = await researchFrom(base,{mode:'replay',replayId:'country-coverage'});
  assert.equal(response.status,200);
  const events = parseEvents(await response.text());
  assert.equal(events.at(-1)[0],'done');
  assert.match(events.at(-1)[1].answer,/model-free replay/);
  assert.match(events.at(-1)[1].answer,/Canada/);
  assert.equal(events.at(-1)[1].mode,'replay');
  assert.ok(events.at(-1)[1].evidence[0].retrievedAt);
});

test('research failures after accepted stream emit no snapshots, draft fragments, or done result', async (t) => {
  const {base} = await fixture(t,{available:true,ask:async (_question,{onProgress}) => {
    onProgress('review');
    throw new Error('private review draft rejected');
  }});
  const response = await researchFrom(base,{mode:'live',question:'Canada?'});
  const raw = await response.text();
  assert.doesNotMatch(raw,/private review draft|event: delta|event: done|event: snapshot/);
  assert.equal(parseEvents(raw).at(-1)[0],'error');
});
