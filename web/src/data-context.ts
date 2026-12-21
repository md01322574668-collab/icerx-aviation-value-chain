import { metricKeys, type Metric } from './contracts.js';

type Dict = Record<string, unknown>;
const object = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const timestamp = (x: unknown): x is string => typeof x === 'string' && x.length <= 40 && Number.isFinite(Date.parse(x));
const hash = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const country = (x: unknown): x is string => typeof x === 'string' && /^[A-Z]{2}$/.test(x);
const count = (x: unknown, max: number): x is number => num(x) && Number.isInteger(x) && x >= 0 && x <= max;
const nullable = (x: unknown): x is number | null => x === null || num(x);

const climateSource = /^https:\/\/www\.ncei\.noaa\.gov\/access\/monitoring\/climate-at-a-glance\/national\/time-series\/110\/tavg\/1\/0\/(1991|2020)-2024\.json$/;
const metric = (x: unknown): x is Metric => metricKeys.some(k => k === x);

export interface Climate {
  source_url: string;
  acquired_at: string;
  sha256: string;
  series: {month: string; value: number}[];
}
export function parseClimate(input: unknown): Climate {
  if (!object(input) || input.mode !== 'frozen_demo' || input.region !== 'contiguous_us' ||
      input.indicator !== 'mean_temperature' || input.unit !== '°F' || input.start_year !== 2020 ||
      input.end_year !== 2024 || !timestamp(input.acquired_at) || !hash(input.sha256) ||
      typeof input.source_url !== 'string' || !climateSource.test(input.source_url) ||
      !Array.isArray(input.series) || input.series.length !== 60) throw new Error('climate_contract');
  const series = input.series.map((row: unknown, i: number) => {
    const month = `${2020 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
    if (!object(row) || row.month !== month || !num(row.value) || row.value < -100 || row.value > 150)
      throw new Error('climate_month');
    return {month, value:row.value};
  });
  return {source_url:input.source_url, acquired_at:input.acquired_at, sha256:input.sha256, series};
}

export interface Edition {snapshot_id: string; sha256: string; acquired_at: string; source_url: string; countries: number}
export interface Difference {
  key: string; country: string; metric: Metric;
  before: number | null; after: number | null; delta: number | null; delta_pct: number | null;
  relative_status: 'available'|'zero_baseline'|'missing';
  direction: 'up'|'down'|'unchanged'|'unavailable';
}
export interface Comparison {domain:'coverage'; before:Edition; after:Edition; diffs:Difference[]}

function edition(x: unknown): Edition {
  if (!object(x) || !hash(x.sha256) || x.snapshot_id !== 'oa-' + x.sha256 || !timestamp(x.acquired_at) ||
      typeof x.source_url !== 'string' || !['https://ourairports.com/data/airports.csv',
        'https://davidmegginson.github.io/ourairports-data/airports.csv'].includes(x.source_url) ||
      !count(x.countries, 676) || x.countries === 0) throw new Error('archive_edition');
  return {snapshot_id:x.snapshot_id, sha256:x.sha256, acquired_at:x.acquired_at, source_url:x.source_url, countries:x.countries};
}
export function parseEditions(x: unknown) {
  if (!object(x) || typeof x.enabled !== 'boolean' || !Array.isArray(x.editions) || x.editions.length > 15 ||
      (!x.enabled && x.editions.length > 0)) throw new Error('archive_index');
  const editions = x.editions.map(edition);
  if (new Set(editions.map(e=>e.snapshot_id)).size !== editions.length) throw new Error('duplicate_archive_edition');
  return {enabled:x.enabled, editions};
}
export function parseComparison(x: unknown, beforeId: string, afterId: string, code: string): Comparison {
  if (!object(x) || x.domain !== 'coverage' || !Array.isArray(x.diffs) || x.diffs.length !== metricKeys.length) throw new Error('archive_diff');
  const before = edition(x.before), after = edition(x.after);
  if (before.snapshot_id !== beforeId || after.snapshot_id !== afterId || Date.parse(before.acquired_at) >= Date.parse(after.acquired_at))
    throw new Error('archive_pair');
  const seen = new Set<string>();
  const diffs: Difference[] = x.diffs.map((row: unknown) => {
    if (!object(row) || !country(row.country) || row.country !== code || !metric(row.metric) ||
        row.key !== row.country + '.' + row.metric || seen.has(row.key) ||
        !nullable(row.before) || !nullable(row.after) || !nullable(row.delta) || !nullable(row.delta_pct))
      throw new Error('archive_diff_row');
    const {key, country: rowCountry, metric: rowMetric, before:b, after:a, delta:d, delta_pct:relative} = row;
    const present = b !== null && a !== null;
    const status = !present ? 'missing' : b === 0 ? 'zero_baseline' : 'available';
    if (row.relative_status !== status || (status === 'available') !== (relative !== null) || present !== (d !== null))
      throw new Error('archive_diff_state');
    const direction = d === null ? 'unavailable' : d > 0 ? 'up' : d < 0 ? 'down' : 'unchanged';
    if (row.direction !== direction) throw new Error('archive_diff_direction');
    seen.add(key);
    return {key,country:rowCountry,metric:rowMetric,before:b,after:a,delta:d,delta_pct:relative,relative_status:status,direction};
  });
  return {domain:'coverage',before,after,diffs};
}

export interface Demand {
  source: {url: string; retrieved_at: string; sha256: string};
  rows: {month: string; total: number; domestic: number; international: number}[];
}
const btsUrl='https://data.bts.gov/Research-and-Statistics/Monthly-Transportation-Statistics/crem-w557';
export function parseDemand(x: unknown): Demand {
  if (!object(x) || x.schema_version !== '1' || !object(x.source) || !object(x.scope) ||
      x.source.url !== btsUrl || !timestamp(x.source.retrieved_at) || !hash(x.source.sha256) ||
      x.scope.seasonally_adjusted !== false || !object(x.period) || x.period.start !== '2024-01' ||
      x.period.end !== '2025-12' || !Array.isArray(x.rows) || x.rows.length !== 24)
    throw new Error('demand_contract');
  const rows = x.rows.map((r: unknown,i:number) => {
    const month = `${2024+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`;
    if(!object(r) || r.month!==month || !count(r.total,200_000_000) || !count(r.domestic,200_000_000) ||
       !count(r.international,200_000_000) || !r.total || !r.domestic || !r.international ||
       Math.abs(r.total-r.domestic-r.international)>10_000)
      throw new Error('demand_row');
    return {month,total:r.total,domestic:r.domestic,international:r.international};
  });
  return {source:{url:x.source.url,retrieved_at:x.source.retrieved_at,sha256:x.source.sha256},rows};
}
