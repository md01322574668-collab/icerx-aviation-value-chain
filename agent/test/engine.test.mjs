import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createResearchEngine } from '../src/engine.mjs';

const models = { provider: 'openai-compatible', model: 'test-research',
  apiKey: 'fixture-key-not-a-secret', dataBase: 'http://127.0.0.1:8000' };
const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };

function chunk(delta, finish_reason = null) {
  return { id: 'fixture-message', object: 'chat.completion.chunk',
    created: 1, model: 'test-research', choices: [{ index: 0, delta, finish_reason }],
    ...(finish_reason ? { usage } : {}) };
}

function toolChunk(name = 'country_coverage', args = '{"countries":["CA"]}', index = 0) {
  return chunk({ role: 'assistant', tool_calls: [{ index, id: 'tool-' + index, type: 'function',
    function: { name, arguments: args } }] });
}

function sse(res, chunks) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const part of chunks) res.write('data: ' + JSON.stringify(part) + '\n\n');
  res.end('data: [DONE]\n\n');
}

async function fixtureServer(t, handler) {
  const calls = [];
  const server = createServer(async (req, res) => {
    try {
      let body = '';
      for await (const part of req) body += part;
      const call = { headers: req.headers, url: req.url, body: JSON.parse(body) };
      calls.push(call);
      await handler(res, call, calls.length);
    } catch {
      res.writeHead(500);
      res.end('Fixture rejected request');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { base: 'http://127.0.0.1:' + server.address().port + '/v1', calls };
}

test('official Pi model adapter and Agent execute an allowlisted tool then cite its observed evidence', async (t) => {
  let reads = 0;
  const mock = await fixtureServer(t, (res, _call, n) => {
    if (n === 1) {
      sse(res, [toolChunk(), chunk({}, 'tool_calls')]);
    } else {
      sse(res, [chunk({ role: 'assistant', content: 'Canada has 10 listed records; 2 are scheduled flags.' }),
        chunk({}, 'stop')]);
    }
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base, fetchImpl: async (url) => {
    reads++;
    assert.equal(url.pathname, '/v1/countries');
    assert.equal(url.searchParams.get('country'), 'CA');
    return Response.json({
      mode: 'live',
      source: { url: 'https://davidmegginson.github.io/ourairports-data/airports.csv',
        acquired_at: '2026-12-21T05:00:00Z', sha256: 'b'.repeat(64) },
      audit: { total_rows: 10, included: 10, closed: 0, invalid_country: 0,
        invalid_identifier: 0, unknown_type: 0, duplicate_identifier: 0 },
      countries: [{ country: 'CA', listed_sites: 10, scheduled_sites: 2, iata_coded_sites: 3,
        scheduled_status_missing: 1, invalid_iata_codes: 0, scheduled_share_pct: 20,
        by_type: { small_airport: 10 } }],
      missing_countries: [],
    });
  } });
  assert.equal(engine.available, true);
  const result = await engine.ask('How many Canadian inventory records have a scheduled flag?');
  assert.equal(reads, 1);
  assert.equal(mock.calls.length, 2);
  assert.equal(mock.calls[0].url, '/v1/chat/completions');
  assert.equal(mock.calls[0].headers.authorization, 'Bearer ' + models.apiKey);
  assert.equal(mock.calls[0].body.model, models.model);
  assert.equal(mock.calls[0].body.tool_choice, 'required');
  assert.equal(mock.calls[1].body.tool_choice, undefined);
  assert.match(JSON.stringify(mock.calls[0].body.messages), /country-level/);
  assert.match(JSON.stringify(mock.calls[0].body.messages), /Coverage Research|coverage-research|coverage research/i);
  assert.deepEqual(mock.calls[0].body.tools.map(({ function: t }) => t.name).sort(),
    ['country_coverage', 'coverage_methodology', 'edition_availability']);
  assert.ok(mock.calls[1].body.messages.some((m) => m.role === 'tool' && /listed_sites/.test(m.content)));
  assert.equal(result.mode, 'agent');
  assert.match(result.answer, /10 listed records/);
  assert.deepEqual(result.evidence.map((e) => e.url), ['https://davidmegginson.github.io/ourairports-data/airports.csv']);
});

test('complete text without a successful tool result is never returned', async (t) => {
  const mock = await fixtureServer(t, (res) => {
    sse(res, [chunk({ role: 'assistant', content: 'Invented result.' }), chunk({}, 'stop')]);
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base });
  await assert.rejects(engine.ask('Test no evidence'), { code: 'no_evidence' });
});

test('bounded requests stop a model that keeps re-asking for a tool', async (t) => {
  const mock = await fixtureServer(t, (res) => {
    sse(res, [toolChunk('coverage_methodology', '{}'), chunk({}, 'tool_calls')]);
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base });
  await assert.rejects(engine.ask('Test repeated tool calls'), { code: 'limit' });
  assert.equal(mock.calls.length, 5);
});

test('credentialed providers are opt-in and invalid endpoint transport fails closed', async () => {
  const engine = createResearchEngine({ provider: 'openai', model: 'gpt-5.2', dataBase: models.dataBase });
  assert.equal(engine.available, false);
  await assert.rejects(engine.ask('Do not use fallback credentials'), { code: 'unavailable' });
  assert.throws(() => createResearchEngine({ ...models, modelBase: 'http://model.example/v1' }), /HTTPS/);
});

test('timeout cancels the model and a cancelled caller does not send a request', async (t) => {
  const mock = await fixtureServer(t, () => {}); // deliberately nonresponsive local model
  const engine = createResearchEngine({ ...models, modelBase: mock.base, timeoutMs: 120 });
  await assert.rejects(engine.ask('Timeout check'), { code: 'timeout' });
  await assert.rejects(engine.ask('Cancelled check', { signal: AbortSignal.abort() }), { code: 'cancelled' });
  assert.ok(mock.calls.length <= 1);
});

test('the global per-engine concurrency cap rejects before a third model request', async (t) => {
  let twoCalls;
  const accepted = new Promise((resolve) => { twoCalls = resolve; });
  const mock = await fixtureServer(t, (_res, _call, n) => {
    if (n === 2) twoCalls();
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base, timeoutMs: 3000 });
  const one = new AbortController();
  const two = new AbortController();
  const first = assert.rejects(engine.ask('One', { signal: one.signal }), { code: 'cancelled' });
  const second = assert.rejects(engine.ask('Two', { signal: two.signal }), { code: 'cancelled' });
  await accepted;
  await assert.rejects(engine.ask('Three'), { code: 'busy' });
  one.abort();
  two.abort();
  await Promise.all([first, second]);
  assert.equal(mock.calls.length, 2);
});

test('methodology-only answers cannot turn directory flags into passenger counts', async (t) => {
  const mock = await fixtureServer(t, (res, _call, n) => {
    if (n === 1) sse(res, [toolChunk('coverage_methodology', '{}'), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role:'assistant', content:'目录记录可以用来判断国家的客运量。'}), chunk({}, 'stop')]);
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base });
  const result = await engine.ask('请解释目录统计口径。');
  assert.match(result.answer,/不能用这个目录判断/);
  assert.doesNotMatch(result.answer,/目录记录可以用来判断/);
  assert.equal(result.evidence.length,2);
  assert.match(result.evidence[0].url,/data-dictionary/);
});

test('explicit source-validity questions cite methodology without waiting for a model', async (t) => {
  const mock = await fixtureServer(t, () => { throw new Error('should not call model'); });
  const engine = createResearchEngine({ ...models, modelBase: mock.base });
  for (const [question, expected] of [
    ['这些目录记录可以用来判断哪个国家的客运量更高吗？', /不能用这个目录判断/],
    ['Can I use this inventory to compare passenger traffic?', /^No\./],
  ]) {
    const result = await engine.ask(question);
    assert.match(result.answer, expected);
    assert.ok(result.evidence.some((item) => item.url.endsWith('data-dictionary.html')));
  }
  assert.equal(mock.calls.length, 0);
});
