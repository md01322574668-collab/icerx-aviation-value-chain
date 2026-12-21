export const metricKeys = ['listed_sites', 'scheduled_sites', 'iata_coded_sites', 'scheduled_share_pct'] as const;
export type Metric = typeof metricKeys[number];
export type Country = Record<Metric, number> & {
  country: string; scheduled_status_missing: number; invalid_iata_codes: number; by_type: Record<string, number>;
};
export type Coverage = {
  source: { url: string; acquired_at: string; last_modified?: string | null; etag?: string | null; sha256: string; bytes: number };
  audit: Record<string, number>; mode: string; countries: Country[]; missing_countries: string[];
};
export type Graph = {
  schema_version: string | number; as_of: string; methodology: string; notice: string;
  sources: { id: string; title: string; url: string }[];
  nodes: { id: string; label: string; description: string; examples: string[]; metric_labels: string[]; source_ids: string[] }[];
  edges: { source: string; target: string; relationship: string; description: string; source_ids: string[] }[];
};
export type Evidence = { title: string; url: string; details?: string; retrievedAt?: string };
export type Report = { answer: string; evidence: Evidence[]; mode: 'replay' | 'agent'; question: string; edition?: Coverage['source'] };

function obj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function string(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every(string); }
export function safeLink(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Invalid URLs are never turned into links. */ }
}
export function parseCoverage(data: unknown): Coverage {
  const doc = obj(data);
  const source = obj(doc?.source);
  const audit = obj(doc?.audit);
  if (!doc || !source || !audit || !safeLink(source.url) ||
      !string(source.acquired_at) || !Number.isFinite(Date.parse(source.acquired_at)) ||
      !string(source.sha256) || !/^[a-f0-9]{64}$/.test(source.sha256) ||
      !positive(source.bytes) || source.bytes === 0 || ![
        'total_rows', 'included', 'closed', 'invalid_country', 'invalid_identifier', 'unknown_type', 'duplicate_identifier',
      ].every(key => positive(audit[key])) || !Object.values(audit).every(positive) ||
      !Array.isArray(doc.countries) || doc.countries.length === 0 || doc.countries.length > 300 ||
      !strings(doc.missing_countries) || !string(doc.mode)) throw new Error('coverage_contract');
  const seen = new Set<string>();
  for (const input of doc.countries as unknown[]) {
    const row = obj(input);
    const byType = obj(row?.by_type);
    if (!row || typeof row.country !== 'string' || !/^[A-Z]{2}$/.test(row.country) || seen.has(row.country) ||
        !positive(row.listed_sites) || !positive(row.scheduled_sites) || !positive(row.iata_coded_sites) ||
        !positive(row.scheduled_status_missing) || !positive(row.invalid_iata_codes) ||
        row.scheduled_sites + row.scheduled_status_missing > row.listed_sites ||
        row.iata_coded_sites + row.invalid_iata_codes > row.listed_sites ||
        typeof row.scheduled_share_pct !== 'number' || !Number.isFinite(row.scheduled_share_pct) ||
        row.scheduled_share_pct < 0 || row.scheduled_share_pct > 100 ||
        !byType || !Object.values(byType).every(positive)) throw new Error('coverage_row');
    seen.add(row.country);
  }
  return doc as unknown as Coverage;
}
export function parseGraph(data: unknown): Graph {
  const doc = obj(data);
  if (!doc || !string(doc.as_of) || !string(doc.methodology) || !string(doc.notice) ||
      !(typeof doc.schema_version === 'string' || typeof doc.schema_version === 'number') ||
      !Array.isArray(doc.nodes) || doc.nodes.length !== 7 || !Array.isArray(doc.edges) ||
      !Array.isArray(doc.sources)) throw new Error('graph_contract');
  const sources = new Set<string>();
  const nodes = new Set<string>();
  for (const value of doc.sources as unknown[]) {
    const s = obj(value);
    if (!s || !string(s.id) || sources.has(s.id) || !string(s.title) || !safeLink(s.url)) throw new Error('graph_source');
    sources.add(s.id);
  }
  for (const value of doc.nodes as unknown[]) {
    const n = obj(value);
    if (!n || !string(n.id) || nodes.has(n.id) || !string(n.label) || !string(n.description) ||
        !strings(n.examples) || !strings(n.metric_labels) || !strings(n.source_ids) ||
        !n.source_ids.every(id => sources.has(id))) throw new Error('graph_node');
    nodes.add(n.id);
  }
  for (const value of doc.edges as unknown[]) {
    const e = obj(value);
    if (!e || !string(e.source) || !string(e.target) || !nodes.has(e.source) || !nodes.has(e.target) ||
        !string(e.relationship) || !string(e.description) || !strings(e.source_ids) ||
        !e.source_ids.every(id => sources.has(id))) throw new Error('graph_edge');
  }
  return doc as unknown as Graph;
}
export function parseAgentResult(value: unknown, question: string): Report {
  const doc = obj(value);
  if (!doc || doc.mode !== 'agent' || !string(doc.answer) || !Array.isArray(doc.evidence)) throw new Error('bad_event');
  const evidence: Evidence[] = [];
  // Preserve cited positions. Unsafe evidence invalidates the result instead of shifting its reference numbers.
  for (const item of doc.evidence as unknown[]) {
    const e = obj(item);
    const url = safeLink(e?.url);
    if (!e || !url || !string(e.title)) throw new Error('bad_event');
    evidence.push({ url, title: e.title, details: string(e.details) ? e.details : undefined,
      retrievedAt: string(e.retrievedAt) ? e.retrievedAt : undefined });
  }
  return { answer: doc.answer, evidence, mode: 'agent', question };
}

export function sortRows(rows: Country[], metric: Metric): Country[] {
  return [...rows].sort((a,b) => b[metric] - a[metric] || a.country.localeCompare(b.country));
}
export type StreamEvent = { event: string; payload: unknown };
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let event = 'message';
  let data: string[] = [];
  let size = 0;
  const flush = (): StreamEvent | null => {
    const lines = data;
    const kind = event;
    data = []; event = 'message'; size = 0;
    return lines.length ? {event: kind, payload: JSON.parse(lines.join('\n'))} : null;
  };
  function line(value: string): StreamEvent | null {
    if (!value.length) return flush();
    if (value.startsWith(':')) return null;
    const at = value.indexOf(':');
    const field = at < 0 ? value : value.slice(0, at);
    const content = at < 0 ? '' : value.slice(at + 1).replace(/^ /, '');
    if (field === 'event') event = content;
    if (field === 'data') {
      size += content.length;
      if (size > 300_000) throw new Error('stream_size');
      data.push(content);
    }
    return null;
  }
  try {
    while (true) {
      const {value, done} = await reader.read();
      pending += decoder.decode(value, {stream: !done});
      let br = pending.search(/[\r\n]/);
      while (br !== -1) {
        const end = pending[br];
        if (!done && end === '\r' && br === pending.length - 1) break;
        const next = br + (end === '\r' && pending[br + 1] === '\n' ? 2 : 1);
        const parsed = line(pending.slice(0, br));
        pending = pending.slice(next);
        if (parsed) yield parsed;
        br = pending.search(/[\r\n]/);
      }
      if (pending.length > 300_000) throw new Error('stream_size');
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function markdownLiteral(value: string): string {
  // Inputs are model/source/user data. Keep them literal in Markdown viewers
  // without copying executable HTML, image syntax, or model-authored links.
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/([\\`*_{}\[\]()|~])/g, '\\$1')
    .replace(/^(\s*)([#\-+])(?=\s|#)/gm, '$1\\$2')
    .replace(/^(\s*\d+)\.(?=\s)/gm, '$1\\.')
    .replace(/\b(https?|javascript|data):/gi, '$1&#58;');
}
export function markdownReport(report: Report): string {
  const label = report.mode === 'replay' ? 'No-key replay (deterministic; not AI)' : 'Pi Agent report';
  const source = report.edition;
  return [
    '# ICERX Aviation | Research report', '', 'Mode: ' + label,
    '\n## Question\n', markdownLiteral(report.question.replace(/[\r\n]+/g, ' ')),
    '\n## Report\n', markdownLiteral(report.answer),
    '\n## Evidence\n', ...report.evidence.map((e, i) =>
      '[' + (i + 1) + '] ' + markdownLiteral(e.title.replace(/[\r\n]+/g, ' ')) + '\n'
      + (safeLink(e.url) ? '<' + safeLink(e.url) + '>' : '')
      + (e.retrievedAt ? '\nRetrieved: ' + markdownLiteral(e.retrievedAt) : '')
      + (e.details ? '\n' + markdownLiteral(e.details) : '')),
    ...(source ? ['\n## Frozen edition', 'Acquired: ' + markdownLiteral(source.acquired_at), 'SHA-256: ' + markdownLiteral(source.sha256)] : []),
    '\nNational inventory coverage only. Not flight, traffic, safety, or operational data.\n',
  ].join('\n');
}

export type Economics = {
  schema_version: '1'; scenario: 'aggregate_cost_sensitivity'; currency: 'USD' | 'EUR' | 'CNY'; unit_revenue: number;
  provenance: {source_mode: 'illustrative_example' | 'operator_assumptions'; observed: false; methodology: string; limitations: string[]};
  nodes: {id: string; label_en: string; label_zh: string}[];
  links: {source: string; target: string; value: number}[];
  allocation: {id: string; label_en: string; label_zh: string; share_bp: number; baseline_value: number; stressed_value: number}[];
  sensitivity: {fuel_shock_bp: number; additional_cost: number; baseline_margin: number; stressed_margin: number};
};
export function parseEconomics(data: unknown): Economics {
  const d = obj(data);
  const p = obj(d?.provenance);
  const v = obj(d?.sensitivity);
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const enZh = (r: Record<string, unknown>) => string(r.label_en) && string(r.label_zh);
  const costIds = ['fuel', 'aircraft_finance', 'infrastructure', 'maintenance', 'distribution', 'carrier_ops', 'residual_margin'];
  if (!d || d.schema_version !== '1' || d.scenario !== 'aggregate_cost_sensitivity' ||
      !['USD','EUR','CNY'].includes(String(d.currency)) || !finite(d.unit_revenue) || d.unit_revenue <= 0 ||
      !p || p.observed !== false || (p.source_mode !== 'illustrative_example' && p.source_mode !== 'operator_assumptions') ||
      !string(p.methodology) || !strings(p.limitations) || !p.limitations.length ||
      !v || !finite(v.fuel_shock_bp) || !finite(v.additional_cost) || !finite(v.baseline_margin) || !finite(v.stressed_margin) ||
      !Array.isArray(d.nodes) || d.nodes.length !== 8 || !Array.isArray(d.links) || d.links.length !== 7 ||
      !Array.isArray(d.allocation) || d.allocation.length !== 7) throw new Error('economics_contract');
  const nodes = new Set<string>();
  for (const item of d.nodes as unknown[]) {
    const n = obj(item);
    if (!n || !string(n.id) || ![...costIds,'unit_revenue'].includes(n.id) || nodes.has(n.id) || !enZh(n)) throw new Error('economics_node');
    nodes.add(n.id);
  }
  const byTarget = new Map<string, number>();
  for (const item of d.links as unknown[]) {
    const l = obj(item);
    if (!l || l.source !== 'unit_revenue' || !string(l.target) || !costIds.includes(l.target) ||
        byTarget.has(l.target) || !finite(l.value) || l.value < 0) throw new Error('economics_link');
    byTarget.set(l.target, l.value);
  }
  const bins = new Set<string>();
  let shares = 0;
  for (const item of d.allocation as unknown[]) {
    const a = obj(item);
    if (!a || !string(a.id) || bins.has(a.id) || !enZh(a) || !positive(a.share_bp) ||
        !finite(a.baseline_value) || byTarget.get(a.id) !== a.baseline_value ||
        !finite(a.stressed_value)) throw new Error('economics_allocation');
    bins.add(a.id); shares += a.share_bp;
  }
  if (shares !== 10_000 || Math.abs([...byTarget.values()].reduce((a,n)=>a+n,0)-d.unit_revenue) > 0.005) throw new Error('economics_balance');
  return d as unknown as Economics;
}
