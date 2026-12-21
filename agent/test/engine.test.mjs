import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

function dataFixture() {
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
    return dataFixture();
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

test('the second Pi Agent uses its own model/key, sees actual counts, and cannot rewrite', async (t) => {
  const primary = await fixtureServer(t, (res, _call, n) => {
    if (n === 1) sse(res, [toolChunk(), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role: 'assistant', content: 'Canada: 10 catalogued sites.'}), chunk({}, 'stop')]);
  });
  const review = await fixtureServer(t, (res) =>
    sse(res, [chunk({role:'assistant', content:'PASS'}), chunk({}, 'stop')]));
  const engine = createResearchEngine({...models, modelBase: primary.base,
    fetchImpl: dataFixture, style: 'briefing',
    reviewer: {...models, model: 'test-review', apiKey: 'fixture-review-only', modelBase: review.base}});
  const events = [];
  const answer = await engine.ask('What is the Canadian count?', {onProgress: (stage) => events.push(stage)});
  assert.deepEqual(events, ['tool:country_coverage', 'review']);
  assert.equal(answer.answer, 'Canada: 10 catalogued sites.');
  assert.match(primary.calls[0].body.messages[0].content, /executive briefing/i);
  assert.equal(review.calls.length, 1);
  const {body, headers} = review.calls[0];
  assert.equal(headers.authorization, 'Bearer fixture-review-only');
  assert.equal(body.model, 'test-review');
  assert.ok(!body.tools?.length);
  const content = body.messages.at(-1).content;
  const payload = JSON.parse(typeof content === 'string' ? content : content.map((part) => part.text).join(''));
  assert.match(payload.results[0].content[0], /"listed_sites":10/);
  assert.doesNotMatch(JSON.stringify(body), /fixture-key-not-a-secret/);
  assert.equal(answer.evidence.length, 1);
});

test('review rejection and invalid decisions withhold draft, but fixed methodology never calls reviewer', async (t) => {
  const primary = await fixtureServer(t, (res, _call, n) => {
    if (n % 2) sse(res, [toolChunk(), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role:'assistant', content:'Draft from researcher.'}), chunk({}, 'stop')]);
  });
  const review = await fixtureServer(t, (res, _call, n) =>
    sse(res, [chunk({role:'assistant', content:n === 1 ? 'REJECT' : 'PASS and replace with other text'}), chunk({}, 'stop')]));
  const engine = createResearchEngine({...models, modelBase: primary.base, fetchImpl: dataFixture,
    reviewer: {...models, modelBase: review.base}});
  const result = await engine.ask('Can I use this inventory to compare passenger traffic?');
  assert.match(result.answer, /^No\./);
  assert.equal(review.calls.length, 0);
  await assert.rejects(engine.ask('What is the Canadian count?'), {code:'no_evidence'});
  await assert.rejects(engine.ask('What is the Canadian count?'), {code:'no_evidence'});
  assert.equal(review.calls.length, 2);
});

test('server entry loads profiles from disk and sends review only to the configured endpoint', async (t) => {
  const primary = await fixtureServer(t, (res, _call, n) => {
    if (n % 2) sse(res, [toolChunk(), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role:'assistant', content:'Canada: 10 catalogued sites.'}), chunk({}, 'stop')]);
  });
  const review = await fixtureServer(t, (res) =>
    sse(res, [chunk({role:'assistant', content:'PASS'}), chunk({}, 'stop')]));
  const data = createServer(async (_req, res) => {
    res.writeHead(200, {'content-type':'application/json'});
    res.end(await dataFixture().text());
  });
  const reservation = createServer();
  const directory = mkdtempSync(join(tmpdir(), 'icerx-server-'));
  t.after(() => {
    data.closeAllConnections();
    data.close();
    rmSync(directory, {recursive:true, force:true});
  });
  data.listen(0, '127.0.0.1');
  await once(data, 'listening');
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((done, reject) => reservation.close((err) => err ? reject(err) : done()));
  const path = join(directory, 'research.json');
  const profile = (model, apiKeyEnv, baseURL) => ({provider:'openai-compatible', model, apiKeyEnv, baseURL});
  writeFileSync(path, JSON.stringify({version:1, style:'concise', models:{
    primary:profile('from-config', 'AVIATION_MODEL_API_KEY', primary.base),
    checker:profile('review-from-config', 'AVIATION_REVIEW_API_KEY', review.base),
  }, agents:{research:'primary', review:'checker'}}));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.mjs', import.meta.url))], {
    env:{...process.env, HOST:'127.0.0.1', PORT:String(port), AVIATION_PUBLIC_ORIGIN:'',
      AVIATION_RESEARCH_TIMEOUT_MS:'3000', AVIATION_RESEARCH_CONFIG:path,
      AVIATION_DATA_BASE_URL:'http://127.0.0.1:' + data.address().port,
      AVIATION_MODEL_API_KEY:'fixture-research', AVIATION_REVIEW_API_KEY:'fixture-review'},
  });
  t.after(() => child.kill());
  child.stderr.resume();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('native server did not come up')), 5000);
    child.once('exit', (code) => {clearTimeout(timer); reject(new Error('server stopped: ' + code));});
    child.stdout.once('data', () => {clearTimeout(timer); resolve();});
  });
  const origin = 'http://127.0.0.1:' + port;
  assert.equal((await (await fetch(origin + '/api/health')).json()).agentConfigured,true);
  const response = await fetch(origin + '/api/chat', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({question:'What is the Canadian count?'})});
  assert.equal(response.status,200);
  assert.equal((await response.json()).answer, 'Canada: 10 catalogued sites.');
  assert.equal(primary.calls[0].body.model, 'from-config');
  assert.equal(review.calls[0].body.model, 'review-from-config');
  const streaming = await fetch(origin + '/api/chat/stream', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({question:'What is the Canadian count?'})});
  assert.equal(streaming.status, 200);
  assert.match(streaming.headers.get('content-type'), /^text\/event-stream/);
  const blocks = (await streaming.text()).trim().split('\n\n');
  const stages = blocks.filter((block) => block.startsWith('event: stage'))
    .map((block) => JSON.parse(block.split('\n')[1].slice(6)).stage);
  assert.deepEqual(stages, ['planning', 'tool:country_coverage', 'review', 'finalizing']);
  assert.match(blocks.at(-1), /event: result.*Canada: 10 catalogued sites/s);
  assert.equal(review.calls.length, 2);
  const research = await fetch(origin + '/api/research/stream', {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({mode:'live',question:'What is the Canadian count?'})});
  assert.equal(research.status,200);
  const frames = (await research.text()).trim().split('\n\n');
  const order = frames.map((frame) => frame.split('\n')[0].slice(7));
  assert.deepEqual(order,['stage','stage','stage','snapshot','stage','delta','done']);
  assert.match(frames.at(-1), /Canada: 10 catalogued sites/);
  assert.equal(review.calls.length,3);
});


test('historical unavailability returns a deterministic scoped result and current source reference', async (t) => {
  const mock = await fixtureServer(t, (res, _call, n) => {
    if (n === 1) sse(res, [toolChunk('edition_availability', '{}'), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role:'assistant', content:'This fabricated historical claim is not shown.'}), chunk({}, 'stop')]);
  });
  const engine = createResearchEngine({ ...models, modelBase: mock.base });
  const stages = [];
  const result = await engine.ask('How did Canada change since 2022?', {onProgress: (stage) => stages.push(stage)});
  assert.match(result.answer, /no archived editions/);
  assert.doesNotMatch(result.answer, /fabricated/);
  assert.ok(result.evidence.some((e) => e.url === 'https://ourairports.com/data/'));
  assert.deepEqual(stages, ['tool:edition_availability']);
});

test('named loopback Ollama does not require a secret or forced tool-choice, but still withholds ungrounded text', async (t) => {
  const mock = await fixtureServer(t, (res, _call, n) => {
    if (n === 1) sse(res, [toolChunk(), chunk({}, 'tool_calls')]);
    else sse(res, [chunk({role:'assistant', content:'Canada: 10 inventory records.'}), chunk({}, 'stop')]);
  });
  const engine = createResearchEngine({provider:'ollama',model:'qwen3:8b',dataBase:models.dataBase,
    modelBase:mock.base,fetchImpl:dataFixture});
  assert.equal(engine.available,true);
  assert.equal((await engine.ask('Canada?')).answer,'Canada: 10 inventory records.');
  assert.equal(mock.calls[0].headers.authorization,'Bearer ollama');
  assert.equal(mock.calls[0].body.tool_choice,undefined);
  await assert.rejects(engine.ask('No evidence this time'),{code:'no_evidence'});
  assert.throws(() => createResearchEngine({provider:'ollama',model:'qwen3:8b',dataBase:models.dataBase,
    modelBase:'https://example.org/v1'}), /loopback/);
});

test('commercial skills ship only with validated assumptions, and deterministic reviewed result overrides false numbers', async (t) => {
  const primary = await fixtureServer(t,(res,_call,n) => {
    if (n===1) sse(res,[toolChunk('fuel_cost_sensitivity','{}'),chunk({},'tool_calls')]);
    else sse(res,[chunk({role:'assistant',content:'This actual airport made USD 50 million.'}),chunk({},'stop')]);
  });
  const review = await fixtureServer(t,(res) =>
    sse(res,[chunk({role:'assistant',content:'PASS'}),chunk({},'stop')]));
  const assumptions = {currency:'EUR',unit_revenue:1000,fuel_shock_bp:2000,fuel_bp:2000,
    aircraft_finance_bp:1000,infrastructure_bp:1000,maintenance_bp:1000,distribution_bp:1000,carrier_ops_bp:3000};
  const base = [200,100,100,100,100,300,100];
  const engine = createResearchEngine({...models,modelBase:primary.base,reviewer:{...models,modelBase:review.base},
    fetchImpl:async (url) => {
      assert.equal(url.pathname,'/v1/scenarios/economics');
      assert.equal(url.searchParams.get('fuel_bp'),'2000');
      return Response.json({schema_version:'1',scenario:'aggregate_cost_sensitivity',currency:'EUR',unit_revenue:1000,
        provenance:{source_mode:'operator_assumptions',observed:false},
        allocation:['fuel','aircraft_finance','infrastructure','maintenance','distribution','carrier_ops','residual_margin']
          .map((id,i)=>({id,share_bp:base[i]*10,baseline_value:base[i],stressed_value:base[i]+(i===0?40:i===6?-40:0)})),
        sensitivity:{fuel_shock_bp:2000,additional_cost:40,baseline_margin:100,stressed_margin:60},
      });
    }});
  const result=await engine.ask('Generic impact of higher fuel cost?',{assumptions});
  assert.match(result.answer,/operator-assumption scenario/);
  assert.match(result.answer,/EUR.*60\.00/);
  assert.doesNotMatch(result.answer,/50 million/);
  assert.deepEqual(primary.calls[0].body.tools.slice(-2).map((t)=>t.function.name),
    ['unit_economics','fuel_cost_sensitivity']);
  assert.equal(review.calls.length,1);
  assert.equal(result.evidence.length,1);
});
