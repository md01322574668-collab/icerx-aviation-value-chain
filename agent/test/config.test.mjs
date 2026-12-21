import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadResearchConfig, resolveResearchConfig } from '../src/config.mjs';

const env = {AVIATION_MODEL_API_KEY: 'fixture-one', AVIATION_REVIEW_API_KEY: 'fixture-two'};
const standard = () => ({
  version: 1,
  style: 'concise',
  models: {
    primary: {provider: 'openrouter', model: 'tool/model', apiKeyEnv: 'AVIATION_MODEL_API_KEY'},
    second: {provider: 'openai-compatible', model: 'reviewer', apiKeyEnv: 'AVIATION_REVIEW_API_KEY',
      baseURL: 'http://127.0.0.1:8001/v1'},
  },
  agents: {research: 'primary'},
});

test('research profile is sufficient, enables selected style and never implicitly selects another model', () => {
  const config = resolveResearchConfig(standard(), env);
  assert.equal(config.model, 'tool/model');
  assert.equal(config.style, 'concise');
  assert.equal(config.apiKey, 'fixture-one');
  assert.equal(config.reviewer, undefined);
});

test('review agent can inherit research profile or route explicitly to another provider', () => {
  const input = standard();
  input.agents.review = 'primary';
  assert.equal(resolveResearchConfig(input, env).reviewer.apiKey, 'fixture-one');
  input.agents.review = 'second';
  const {reviewer} = resolveResearchConfig(input, env);
  assert.equal(reviewer.provider, 'openai-compatible');
  assert.equal(reviewer.apiKey, 'fixture-two');
  assert.equal(reviewer.modelBase, 'http://127.0.0.1:8001/v1');
  assert.throws(() => resolveResearchConfig(input, {}), /review key/);
});

test('schema rejects embedded keys, unknown roles/styles, and unsafe endpoint without echoing values', () => {
  for (const mutate of [
    (input) => {input.models.primary.apiKey = 'private-marker';},
    (input) => {input.models.primary.apiKeyEnv = 'private-marker';},
    (input) => {input.agents.review = 'private-marker';},
    (input) => {input.style = 'private-marker';},
    (input) => {input.models.second.baseURL = 'https://user:private-marker@example.org';},
  ]) {
    const input = standard();
    mutate(input);
    assert.throws(() => resolveResearchConfig(input, env),
      (error) => /Invalid research configuration/.test(error.message) && !error.message.includes('private-marker'));
  }
});

test('explicit config path is authoritative; malformed or missing files never fall back', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'icerx-config-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const path = join(directory, 'model.json');
  const settings = {...env, AVIATION_RESEARCH_CONFIG: path, AVIATION_MODEL_ID: 'not-selected'};
  assert.throws(() => loadResearchConfig(settings), /cannot read/);
  writeFileSync(path, '{"invalid":PrivateMarker}');
  assert.throws(() => loadResearchConfig(settings), {message: /invalid JSON/});
  writeFileSync(path, JSON.stringify(standard()));
  assert.equal(loadResearchConfig(settings).model, 'tool/model');
});


test('local Ollama and hosted DeepSeek examples resolve explicit compatible origins without default credentials', () => {
  const profile = (name) => fileURLToPath(new URL('../config/research.' + name + '.example.json', import.meta.url));
  const ollama = loadResearchConfig({AVIATION_RESEARCH_CONFIG:profile('ollama'), AVIATION_OLLAMA_API_KEY:'ollama'});
  assert.equal(ollama.modelBase, 'http://127.0.0.1:11434/v1');
  assert.equal(ollama.provider, 'ollama');
  assert.equal(ollama.apiKey, undefined);
  assert.equal(ollama.reviewer, undefined);
  const deepseek = loadResearchConfig({AVIATION_RESEARCH_CONFIG:profile('deepseek')});
  assert.equal(deepseek.provider, 'deepseek');
  assert.equal(deepseek.modelBase, undefined);
  assert.equal(deepseek.model, 'deepseek-flash');
  assert.equal(deepseek.apiKey, undefined);
});


test('named Ollama rejects host redirection and configured API key', () => {
  const value = standard();
  value.models.primary = {provider:'ollama',model:'qwen3:8b',baseURL:'https://example.org/v1'};
  assert.throws(() => resolveResearchConfig(value,env), /loopback/);
  value.models.primary = {provider:'ollama',model:'qwen3:8b',apiKeyEnv:'AVIATION_MODEL_API_KEY'};
  assert.throws(() => resolveResearchConfig(value,env), /no operator credential/);
});
