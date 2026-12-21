import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { makeResearchTools, readAggregateJson } from './research.mjs';
import { COMMERCIAL_TOOLS, makeCommercialTools, normalizeCommercialAssumptions } from './commercial.mjs';

const CONTRACTS = Object.freeze({
  country_coverage: {
    inputSchema: z.strictObject({countries: z.array(z.string().regex(/^[A-Za-z]{2}$/)).min(1).max(8)}),
    openWorldHint: true,
  },
  coverage_methodology: {inputSchema: z.strictObject({}), openWorldHint: false},
  edition_availability: {inputSchema: z.strictObject({}), openWorldHint: false},
});

const SNAPSHOT_RESOURCE = 'icerx://snapshots/latest';
const SNAPSHOT_SOURCE = 'https://ourairports.com/data/';
const CLIMATE_RESOURCE = 'icerx://climate/contiguous-us-mean-temperature';
const NOAA_MONTHLY = 'https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series/110/tavg/1/0/1991-2024.json';
const NOAA_FROZEN_MONTHLY = NOAA_MONTHLY.replace('1991-2024.json', '2020-2024.json');
const NOAA_METHOD = 'https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc%3AC00005';
const CLIMATE_MONTHS = Array.from({length:60}, (_,index) =>
  `${2020+Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`);
const CATALOG_EDITIONS = new Set([
  'https://davidmegginson.github.io/ourairports-data/airports.csv',
  'https://ourairports.com/data/airports.csv',
]);
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const share = z.number().int().min(0).max(10_000);
const keySchema = z.strictObject({
  currency:z.enum(['USD','EUR','CNY']),
  unit_revenue:z.number().min(0.01).max(1_000_000)
    .refine((n) => Math.abs(n*100-Math.round(n*100)) <= 1e-6, 'At most two monetary decimals'),
  fuel_shock_bp:z.number().int().min(-10_000).max(20_000),
  fuel_bp:share, aircraft_finance_bp:share, infrastructure_bp:share,
  maintenance_bp:share, distribution_bp:share, carrier_ops_bp:share,
}).refine((item) => item.fuel_bp + item.aircraft_finance_bp + item.infrastructure_bp +
  item.maintenance_bp + item.distribution_bp + item.carrier_ops_bp <= 10_000,
'The six cost shares must total at most 10,000 basis points');

function verifiedMetadata(index) {
  if (typeof index?.enabled !== 'boolean' || index.limit !== 1 ||
      !Array.isArray(index.editions) || index.editions.length > 1 ||
      (!index.enabled && index.editions.length)) throw new TypeError('Invalid archive index');
  if (!index.enabled) return {status:'disabled',enabled:false,edition:null};
  if (!index.editions.length) return {status:'empty',enabled:true,edition:null};
  const item = index.editions[0];
  if (typeof item?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) ||
      item.snapshot_id !== 'oa-' + item.sha256 || !CATALOG_EDITIONS.has(item.source_url) ||
      typeof item.acquired_at !== 'string' || !timestamp.test(item.acquired_at) ||
      !Number.isFinite(Date.parse(item.acquired_at)) ||
      !Number.isSafeInteger(item.countries) || item.countries < 1 || item.countries > 676) {
    throw new TypeError('Invalid archived edition metadata');
  }
  return {status:'available',enabled:true,edition:{
    snapshot_id:item.snapshot_id, sha256:item.sha256,
    acquired_at:new Date(item.acquired_at).toISOString(), country_count:item.countries,
    source:SNAPSHOT_SOURCE,
  }, notice:'Archive index metadata only. Acquisition time is not a record verification date.'};
}

function verifiedRegionalClimate(raw, frozenDemo) {
  const source = frozenDemo ? NOAA_FROZEN_MONTHLY : NOAA_MONTHLY;
  const modes = frozenDemo ? ['frozen_demo'] : ['live','cache','stale_cache'];
  if (raw?.region !== 'contiguous_us' || raw.indicator !== 'mean_temperature' || raw.unit !== '°F' ||
      raw.source_url !== source || raw.methodology_url !== NOAA_METHOD ||
      !modes.includes(raw.mode) || typeof raw.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(raw.sha256) || typeof raw.acquired_at !== 'string' ||
      !timestamp.test(raw.acquired_at) || !Number.isFinite(Date.parse(raw.acquired_at)) ||
      raw.coverage_start_year !== 1991 || raw.coverage_end_year !== 2024 ||
      raw.start_year !== 2020 || raw.end_year !== 2024 ||
      !Array.isArray(raw.series) || raw.series.length !== CLIMATE_MONTHS.length) {
    throw new TypeError('Invalid regional climate metadata');
  }
  const series = raw.series.map((row,i) => {
    if (row?.month !== CLIMATE_MONTHS[i] || !Number.isFinite(row.value) || row.value < -80 || row.value > 150) {
      throw new TypeError('Invalid regional month or temperature');
    }
    return {month:row.month,value:row.value};
  });
  return {status:'available',region:'contiguous_us',indicator:'mean_temperature',unit:'°F',
    analysis_start_year:2020,analysis_end_year:2024,source:raw.source_url,methodology:raw.methodology_url,
    acquired_at:new Date(raw.acquired_at).toISOString(),sha256:raw.sha256,mode:raw.mode,series,
    notice:'Historical regional monthly climate context only, not weather at airports, a forecast, or an assessment of flight operations.'};
}

function resultEnvelope(result,evidence) {
  const structuredContent = {result:result.details, evidence};
  return {...(result.isError ? {isError:true} : {}), structuredContent,
    content:[{type:'text', text:JSON.stringify(structuredContent)}]};
}

export function createMcpServer({dataBase = 'http://127.0.0.1:8000', fetchImpl = globalThis.fetch, maxActive = 2, frozenDemo = false} = {}) {
  if (!Number.isInteger(maxActive) || maxActive < 1 || maxActive > 4) {
    throw new TypeError('MCP concurrency must be an integer from one to four.');
  }
  const server = new McpServer({name:'icerx-aviation-research', version:'2.1.0'}, {
    instructions: 'Read-only civilian national inventory aggregates and hypothetical commercial calculations. ' +
      'Do not assume they measure traffic, flight activity, safety, facility security, or observed commercial outcomes. ' +
      'The latest snapshot resource is metadata only; it does not expose records, fetch editions, or compare history.',
  });
  let active = 0;
  // Validate the configured origin before starting the protocol. Client arguments
  // are never consulted when selecting an endpoint, credentials, or tools.
  const catalog = makeResearchTools({dataBase, fetchImpl});
  async function runTool(name, params, context) {
    if (active >= maxActive) {
      return {isError:true, content:[{type:'text', text:'Research slots are busy; try again shortly.'}]};
    }
    active++;
    try {
      const evidence = [];
      const signal = context?.signal;
      signal?.throwIfAborted();
      const commercial = COMMERCIAL_TOOLS.includes(name);
      const tools = commercial
        ? makeCommercialTools({dataBase, fetchImpl, assumptions:normalizeCommercialAssumptions(params),
          signal,evidence,scenarios:new Map()})
        : makeResearchTools({dataBase, fetchImpl, signal,evidence});
      const result = await tools.find((item) => item.name === name)
        .execute('mcp', commercial ? {} : params, signal);
      return resultEnvelope(result,evidence);
    } catch {
      return {isError:true, content:[{type:'text', text:'The requested aggregate could not be verified.'}]};
    } finally {
      active--;
    }
  }
  const commercialDescriptions = Object.freeze({
    unit_economics: 'Allocate an abstract unit of revenue using six explicit operator cost shares. No route, aircraft, or measured financial inputs.',
    fuel_cost_sensitivity: 'Calculate the generic fuel-expense change and unallocated residual using explicit operator assumptions; all other costs and revenue fixed.',
  });
  for (const entry of [...catalog, ...COMMERCIAL_TOOLS.map((name) => ({
    name,label:name === 'unit_economics' ? 'Aggregate unit economics' : 'Generic fuel sensitivity',
    description:commercialDescriptions[name],
  }))]) {
    const {inputSchema, openWorldHint} = CONTRACTS[entry.name] ??
      {inputSchema:keySchema, openWorldHint:false};
    server.registerTool(entry.name, {
      title:entry.label, description:entry.description, inputSchema,
      annotations:{readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint},
    }, (params,context) => runTool(entry.name,params,context));
  }

  function registerBoundedResource({name,uri,title,description,path,normalize,unavailable}) {
    const endpoint = new URL(path,dataBase);
    server.registerResource(name,uri,{title,description,mimeType:'application/json'}, async (_uri,context) => {
      let metadata = unavailable;
      if (active < maxActive) {
        active++;
        try {
          const requestSignal = AbortSignal.any([context?.signal, AbortSignal.timeout(6000)].filter(Boolean));
          requestSignal.throwIfAborted();
          const fetched = await fetchImpl(new URL(endpoint),{method:'GET',redirect:'error',
            headers:{Accept:'application/json'},signal:requestSignal});
          metadata = normalize(await readAggregateJson(fetched));
        } catch {
          // A failed origin call is never available, empty or disabled data.
        } finally {
          active--;
        }
      }
      return {contents:[{uri,mimeType:'application/json',text:JSON.stringify(metadata)}]};
    });
  }
  registerBoundedResource({
    name:'latest-snapshot-metadata',uri:SNAPSHOT_RESOURCE,title:'Latest archived national edition metadata',
    description:'One latest archived edition reference and SHA-256, or a disabled, empty, or unavailable state. No raw records.',
    path:'/v1/snapshots?limit=1',normalize:verifiedMetadata,
    unavailable:{status:'unavailable',enabled:null,edition:null},
  });
  registerBoundedResource({
    name:'historical-regional-climate-context',uri:CLIMATE_RESOURCE,title:'Historical climate context for the contiguous U.S.',
    description:'Monthly contiguous-U.S. regional mean temperature for 2020–2024. Historical context only; no airport, forecast or operational data.',
    path:'/v1/climate/monthly?region=contiguous_us&indicator=mean_temperature&start_year=2020&end_year=2024',
    normalize:(raw) => verifiedRegionalClimate(raw,frozenDemo),unavailable:{status:'unavailable',series:[]},
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const server = createMcpServer({dataBase:process.env.AVIATION_DATA_BASE_URL});
    await server.connect(new StdioServerTransport());
  } catch {
    console.error('Failed to start the aviation research MCP server. Check the configured data origin.');
    process.exitCode = 1;
  }
}
