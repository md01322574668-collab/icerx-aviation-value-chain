#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createMcpServer } from './mcp-server.mjs';
import { readAggregateJson } from './research.mjs';

const usage = 'Usage: aviation-mcp [--offline] [--data-url=http://127.0.0.1:8000]';
const args = process.argv.slice(2);
let base, offline;
try {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    process.exit(0);
  }
  let origin = process.env.AVIATION_DATA_BASE_URL || 'http://127.0.0.1:8000';
  offline = false;
  let explicitOrigin = false;
  for (const arg of args) {
    if (arg === '--offline' && !offline) offline = true;
    else if (arg.startsWith('--data-url=') && !explicitOrigin && arg.slice(11)) {
      origin = arg.slice(11);
      explicitOrigin = true;
    } else throw new TypeError('Unexpected or duplicate argument');
  }
  base = new URL(origin);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash) throw new TypeError('Invalid data origin');
} catch {
  console.error(usage);
  process.exit(2);
}

async function hasService() {
  try {
    const response = await fetch(new URL('/healthz', base), {
      signal: AbortSignal.timeout(1200), redirect: 'error',
      headers: {Accept:'application/json'},
    });
    return (await readAggregateJson(response))?.status === 'ok';
  } catch {
    return false;
  }
}

function offlineData(snapshot, climate) {
  const index = new Map(snapshot.countries.map(row => [row.country, row]));
  return async (input, {signal} = {}) => {
    signal?.throwIfAborted();
    const url = new URL(input);
    if (url.pathname === '/v1/climate/monthly' &&
        url.search === '?region=contiguous_us&indicator=mean_temperature&start_year=2020&end_year=2024') {
      return Response.json(climate);
    }
    if (url.pathname !== '/v1/countries') return Response.json({status:'unavailable'}, {status:503});
    const countries = url.searchParams.getAll('country');
    // Reuse the MCP server's strict argument and output validation; serve only the selected slice.
    return Response.json({
      mode:'offline_cache', source:snapshot.source, audit:snapshot.audit,
      countries:countries.filter(code => index.has(code)).map(code => index.get(code)),
      missing_countries:countries.filter(code => !index.has(code)),
    });
  };
}

try {
  const live = !offline && await hasService();
  const load = async name => JSON.parse(await readFile(new URL('../data/' + name,import.meta.url),'utf8'));
  const fetchImpl = live ? globalThis.fetch : offlineData(await load('coverage.json'), await load('climate.json'));
  const server = createMcpServer({dataBase:base.href, fetchImpl, frozenDemo:!live});
  await server.connect(new StdioServerTransport());
} catch {
  console.error('Could not start Aviation MCP; check package data and data origin.');
  process.exitCode = 1;
}
