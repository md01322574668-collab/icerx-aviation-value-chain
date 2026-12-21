import { readFileSync } from 'node:fs';

export const STYLES = Object.freeze({
  concise: 'Lead with the answer. Use short prose and omit repetitive detail.',
  analyst: 'Lead with the result, then explain the comparison and its material limitations.',
  briefing: 'Write a short executive briefing. Separate key findings from caveats.',
});
const PROVIDERS = new Set(['openai', 'anthropic', 'google', 'openrouter', 'openai-compatible', 'deepseek', 'ollama']);
const profileName = /^[a-z][a-z0-9_-]{0,39}$/;
const keyName = /^AVIATION_[A-Z0-9_]*API_KEY$/;

function fail(location, reason) {
  throw new Error(`Invalid research configuration (${location}): ${reason}`);
}

function object(value, path, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'expected an object');
  if (fields && Object.keys(value).some((k) => !fields.includes(k))) fail(path, 'unknown field');
  return value;
}

export function resolveResearchConfig(input, env = process.env) {
  const { version, style = 'analyst', models, agents } = object(input, 'root',
    ['version', 'style', 'models', 'agents']);
  if (version !== 1) fail('version', 'expected 1');
  if (typeof style !== 'string' || !Object.hasOwn(STYLES, style)) {
    fail('style', 'choose concise, analyst, or briefing');
  }
  const table = new Map();
  for (const [name, row] of Object.entries(object(models, 'models'))) {
    if (!profileName.test(name) || table.size >= 16) fail('models', 'invalid profile name or too many profiles');
    const { provider, model, apiKeyEnv, baseURL } = object(row, 'model profile',
      ['provider', 'model', 'apiKeyEnv', 'baseURL']);
    if (!PROVIDERS.has(provider)) fail('model provider', 'unsupported provider');
    if (typeof model !== 'string' || !/^[\w.\-/:]{1,160}$/.test(model)) fail('model', 'invalid model ID');
    if (provider === 'ollama') {
      if (apiKeyEnv !== undefined) fail('apiKeyEnv', 'named Ollama uses no operator credential');
    } else if (typeof apiKeyEnv !== 'string' || !keyName.test(apiKeyEnv)) {
      fail('apiKeyEnv', 'use an AVIATION_*API_KEY environment variable name, not a key value');
    }
    if (provider === 'ollama' && baseURL !== undefined) {
      let parsed;
      try { if (typeof baseURL === 'string') parsed = new URL(baseURL); } catch {}
      if (!parsed || !['http:','https:'].includes(parsed.protocol) ||
          !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname) ||
          !['/v1','/v1/'].includes(parsed.pathname) || parsed.username || parsed.password ||
          parsed.search || parsed.hash) fail('baseURL', 'named Ollama requires a loopback /v1 endpoint');
    } else if (provider === 'openai-compatible') {
      let parsed;
      try { if (typeof baseURL === 'string') parsed = new URL(baseURL); } catch {}
      if (!parsed || !(parsed.protocol === 'https:' || (parsed.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))) ||
        parsed.username || parsed.password || parsed.search || parsed.hash) {
        fail('baseURL', 'expected HTTPS or loopback HTTP without credentials, query or fragment');
      }
    } else if (baseURL !== undefined) fail('baseURL', 'only openai-compatible or loopback Ollama accepts a custom URL');
    table.set(name, { provider, model, apiKeyEnv, modelBase: baseURL });
  }
  const roles = object(agents, 'agents', ['research', 'review']);
  function modelFor(role) {
    const selected = table.get(roles[role]);
    if (!selected) fail(`agents.${role}`, 'expected a configured profile name');
    const {apiKeyEnv, ...model} = selected;
    const apiKey = apiKeyEnv ? env[apiKeyEnv] : undefined;
    if (role === 'review' && model.provider !== 'ollama' && !apiKey?.trim()) fail('agents.review', 'review key environment variable is missing');
    return {...model, apiKey: apiKey?.trim() || undefined};
  }
  return {...modelFor('research'), style,
    reviewer: roles.review === undefined ? undefined : modelFor('review')};
}

export function loadResearchConfig(env = process.env) {
  const override = env.AVIATION_RESEARCH_CONFIG;
  const path = override || new URL('../config/research.local.json', import.meta.url);
  let data;
  try {
    data = readFileSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT' || override) fail('file', 'cannot read selected configuration');
    return {provider: env.AVIATION_MODEL_PROVIDER, model: env.AVIATION_MODEL_ID,
      apiKey: env.AVIATION_MODEL_API_KEY, modelBase: env.AVIATION_MODEL_BASE_URL};
  }
  if (data.length > 32_768) fail('file', 'must be at most 32 KiB');
  let input;
  try { input = JSON.parse(data.toString('utf8')); }
  catch { fail('file', 'invalid JSON'); }
  return resolveResearchConfig(input, env);
}
