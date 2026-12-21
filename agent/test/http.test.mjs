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
