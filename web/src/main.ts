import './style.css';
import { metricKeys, safeLink, parseCoverage, parseGraph, parseAgentResult, readEvents, sortRows, markdownReport } from './contracts';
import type { Country, Coverage, Graph, Metric, Report } from './contracts';
import { isTerm, translate } from './i18n';
import type { Language, Term } from './i18n';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error('Missing page element: ' + id);
  return found as T;
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, content?: string, className?: string) {
  const elem = document.createElement(tag);
  if (content !== undefined) elem.textContent = content;
  if (className) elem.className = className;
  return elem;
}
function link(url: unknown, label: string) {
  const href = safeLink(url);
  if (!href) return node('span', label);
  const anchor = node('a', label);
  anchor.href = href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; anchor.referrerPolicy = 'no-referrer';
  return anchor;
}
function saved(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function save(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* Optional preference. */ } }
function revealed(id: string, open: boolean) { el(id).hidden = !open; }

type View = 'coverage' | 'chain' | 'research';
type Mode = Report['mode'];
type Replay = 'compare' | 'method' | 'source';
const assetRoot = import.meta.env.BASE_URL;
const staticPreview = import.meta.env.VITE_STATIC_PREVIEW === '1';
const chosenDefault = ['CA', 'AU', 'CN', 'GB'];
const metricTitles: Record<Metric, Term> = {
  listed_sites: 'listed', scheduled_sites: 'scheduled', iata_coded_sites: 'iata', scheduled_share_pct: 'share',
};
const stageTitles: Record<string, Term> = {
  planning: 'planning', 'tool:country_coverage': 'toolCoverage', 'tool:coverage_methodology': 'toolMethod',
  'tool:edition_availability': 'toolEditions', review: 'review', finalizing: 'finalizing',
};
const auditTitles: Record<string, Term> = {
  total_rows: 'auditRows', included: 'auditIncluded', closed: 'auditClosed', invalid_country: 'auditCountry',
  invalid_identifier: 'auditId', unknown_type: 'auditType', duplicate_identifier: 'auditDuplicate',
};
const zhStages: Record<string, string> = {
  manufacturing:'制造与供应', finance:'资产与金融', carriers:'航空承运',
  infrastructure:'基础设施与服务', maintenance:'全生命周期保障', distribution:'分销与渠道', demand:'终端需求',
};
const positions = [[14, 20], [14, 52], [49, 52], [47, 20], [14, 84], [83, 20], [83, 70]];
const optional: Record<Mode, Report | undefined> = {replay: undefined, agent: undefined};
const input = el<HTMLInputElement>('country-search');
const question = el<HTMLTextAreaElement>('question');
const form = el<HTMLFormElement>('research');
let language: Language = saved('icerx.aviation.lang') === 'zh-CN' ? 'zh-CN' : 'en';
let theme = saved('icerx.aviation.theme') === 'light' ? 'light' : 'dark';
let view: View = 'coverage';
let mode: Mode = 'replay';
let metric: Metric = 'listed_sites';
let coverage: Coverage | undefined;
let graph: Graph | undefined;
let coverageError = false;
let graphError = false;
let selectedNode = 'carriers';
let configured: boolean | undefined = staticPreview ? false : undefined;
let checkFinished = staticPreview;
let selected = new Set(chosenDefault);
let active: AbortController | undefined;
let replayPreset: Replay | undefined;
let progress: Term[] = [];
let statusText: Term | undefined;
let errorText: Term | undefined;
const t = (key: Term) => translate(language, key);
const num = (n: number, digits = 0) => new Intl.NumberFormat(language, {maximumFractionDigits: digits}).format(n);
const countryName = (code: string) => {
  try { return new Intl.DisplayNames([language], {type: 'region'}).of(code) || code; }
  catch { return code; }
};
const graphName = (id: string) => {
  const item = graph?.nodes.find(n => n.id === id);
  return (language === 'zh-CN' ? zhStages[id] : undefined) || item?.label || id;
};

function applyTheme() {
  document.documentElement.dataset.theme = theme;
  el('theme').setAttribute('aria-pressed', String(theme === 'light'));
  el('theme-label').textContent = t(theme === 'light' ? 'dark' : 'light');
}
function applyLanguage() {
  document.documentElement.lang = language;
  document.title = 'ICERX | ' + (language === 'en' ? 'Aviation Research Terminal' : '航空价值链研究终端');
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = elem.dataset.i18n;
    if (key && isTerm(key)) elem.textContent = t(key);
  }
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = elem.dataset.i18nAria;
    if (key && isTerm(key)) elem.setAttribute('aria-label', t(key));
  }
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n-placeholder]')) {
    const key = elem.dataset.i18nPlaceholder;
    if (key && isTerm(key)) elem.setAttribute('placeholder', t(key));
  }
  const toggle = el('language');
  toggle.textContent = language === 'en' ? '中文' : 'EN';
  toggle.lang = language === 'en' ? 'zh-CN' : 'en';
  toggle.setAttribute('aria-label', language === 'en' ? '切换至中文' : 'Switch to English');
  applyTheme(); renderCountries(); renderCoverage(); renderGraph(); renderEdition(); renderMode();
  if (replayPreset) optional.replay = createReplay(replayPreset);
  renderReport();
}

function setView(next: View) {
  view = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) {
    if (button.dataset.view === next) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    revealed('panel-' + button.dataset.view, button.dataset.view === next);
  }
  renderGraphSources();
  renderEvidence();
}

function activeRows(): Country[] { return coverage?.countries.filter(row => selected.has(row.country)) ?? []; }
function renderCountries(refocus?: string) {
  const list = el('countries');
  list.replaceChildren();
  el('selection-count').textContent = coverage ? selected.size + ' / 6' : '—';
  if (!coverage) {
    list.append(node('p', t(coverageError ? 'coverageError' : 'loadingCoverage'), 'fine'));
    return;
  }
  const needle = input.value.trim().toLocaleLowerCase(language);
  const rows = [...coverage.countries].sort((a, b) => countryName(a.country).localeCompare(countryName(b.country), language));
  for (const row of rows) {
    const code = row.country;
    const name = countryName(code);
    if (needle && ![code, name].some(key => key.toLocaleLowerCase(language).includes(needle))) continue;
    const entry = node('label', undefined, 'country-option');
    const check = node('input');
    check.type = 'checkbox';
    check.id = 'single-country-' + code;
    check.checked = selected.has(code);
    check.disabled = !check.checked && selected.size >= 6;
    check.addEventListener('change', () => {
      if (check.checked && selected.size < 6) selected.add(code);
      else selected.delete(code);
      renderCountries(code); renderCoverage();
      if (replayPreset) { optional.replay = createReplay(replayPreset); renderReport(); }
    });
    entry.append(check, node('span', name, 'country-name'), node('code', code));
    list.append(entry);
  }
  if (!list.childElementCount) list.append(node('p', t('noMatch'), 'fine'));
  if (selected.size >= 6) list.append(node('p', t('maxCountries'), 'fine'));
  if (refocus) document.getElementById('single-country-' + refocus)?.focus();
}
function metricString(row: Country, key: Metric) {
  return num(row[key], key === 'scheduled_share_pct' ? 2 : 0) + (key === 'scheduled_share_pct' ? '%' : '');
}
function renderCoverage() {
  const rows = sortRows(activeRows(), metric);
  const chart = el('chart');
  const table = el('coverage-body');
  chart.replaceChildren(); table.replaceChildren();
  el('chart-title').textContent = t(metricTitles[metric]);
  el('chart-scale').textContent = rows.length ? t(metric === 'scheduled_share_pct' ? 'percentageScale' : 'relative') : '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-metric]')) b.setAttribute('aria-pressed', String(b.dataset.metric === metric));
  const state = el('coverage-state');
  state.hidden = rows.length > 0;
  revealed('table-wrap', rows.length > 0);
  state.textContent = !coverage ? t(coverageError ? 'coverageError' : 'loadingCoverage') : t('emptySelection');
  if (!rows.length) return;
  const max = metric === 'scheduled_share_pct' ? 100 : Math.max(1, ...rows.map(row => row[metric]));
  rows.forEach((row, index) => {
    const line = node('div', undefined, 'bar-row');
    const label = node('div', undefined, 'bar-label');
    label.append(node('code', row.country), node('span', countryName(row.country)));
    const track = node('span', undefined, 'bar-track');
    const fill = node('span', undefined, 'bar-fill');
    fill.style.width = (100 * row[metric] / max) + '%';
    fill.classList.add('bar-' + index);
    track.append(fill);
    line.append(label, track, node('b', metricString(row, metric), 'bar-value'));
    chart.append(line);
    const tr = node('tr');
    const heading = node('th', countryName(row.country) + ' (' + row.country + ')');
    heading.scope = 'row';
    tr.append(heading, ...metricKeys.map(k => node('td', metricString(row, k), k === metric ? 'emphasis' : undefined)));
    table.append(tr);
  });
}
function renderEdition() {
  const target = el('edition');
  target.replaceChildren();
  const source = coverage?.source;
  if (!source) { target.append(node('p', t(coverageError ? 'coverageError' : 'editionAwait'), 'fine')); return; }
  const tile = node('section', undefined, 'provenance-card');
  tile.append(node('p', t('frozen'), 'mini-kicker'), node('h3', t('primarySource')));
  const list = node('dl', undefined, 'meta-list');
  list.append(node('dt', t('acquired')), node('dd', source.acquired_at.replace('+00:00', 'Z')));
  if (typeof source.last_modified === 'string' && source.last_modified) list.append(node('dt', t('modified')), node('dd', source.last_modified));
  tile.append(list, link(source.url, t('sourceOpen') + ' ↗'));
  const more = node('details');
  more.append(node('summary', t('inspectAll')));
  const dl = node('dl', undefined, 'meta-list');
  const hash = node('dd'); hash.append(node('code', source.sha256, 'checksum'));
  dl.append(node('dt', t('hash')), hash, node('dt', t('rawBytes')), node('dd', num(source.bytes)));
  const audit = node('dl', undefined, 'audit-list');
  Object.entries(auditTitles).forEach(([key, label]) => {
    if (coverage && Object.hasOwn(coverage.audit, key)) audit.append(node('dt', t(label)), node('dd', num(coverage.audit[key])));
  });
  more.append(dl, node('h4', t('sourceAudit')), audit, node('p', t('auditScope'), 'fine'));
  tile.append(more); target.append(tile);
}
function coordinate(index: number) { return positions[index] ?? [50, 50]; }
function renderGraph() {
  const state = el('chain-state');
  state.hidden = Boolean(graph);
  state.textContent = t(graphError ? 'chainError' : 'loadingChain');
  revealed('graph-wrap', Boolean(graph)); revealed('chain-detail', Boolean(graph)); revealed('chain-list', Boolean(graph));
  if (!graph) return;
  if (!graph.nodes.some(n => n.id === selectedNode)) selectedNode = graph.nodes[0].id;
  const container = el('graph');
  container.replaceChildren();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 600 340');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  const svgNS = svg.namespaceURI!;
  for (const edge of graph.edges) {
    const a = graph.nodes.findIndex(n => n.id === edge.source);
    const b = graph.nodes.findIndex(n => n.id === edge.target);
    const [x1, y1] = coordinate(a);
    const [x2, y2] = coordinate(b);
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(x1 * 6)); line.setAttribute('y1', String(y1 * 3.4));
    line.setAttribute('x2', String(x2 * 6)); line.setAttribute('y2', String(y2 * 3.4));
    if (edge.source === selectedNode || edge.target === selectedNode) line.classList.add('linked');
    svg.append(line);
  }
  container.append(svg);
  graph.nodes.forEach((item, index) => {
    const b = node('button', undefined, 'graph-node');
    b.id = 'graph-node-' + item.id;
    b.type = 'button'; b.setAttribute('aria-pressed', String(item.id === selectedNode));
    b.style.left = coordinate(index)[0] + '%'; b.style.top = coordinate(index)[1] + '%';
    b.append(node('span', '0' + (index + 1), 'node-index'), node('strong', graphName(item.id)));
    b.addEventListener('click', () => { selectedNode = item.id; renderGraph(); document.getElementById(b.id)?.focus(); });
    container.append(b);
  });
  const chosen = graph.nodes.find(n => n.id === selectedNode)!;
  const detail = el('chain-detail');
  detail.replaceChildren(node('p', t('selectedStage'), 'mini-kicker'), node('h3', graphName(chosen.id)), node('p', chosen.description));
  if (chosen.examples.length) detail.append(node('p', t('examples') + ': ' + chosen.examples.join(' · '), 'fine'));
  if (chosen.metric_labels.length) detail.append(node('p', t('metricsCandidate') + ': ' + chosen.metric_labels.join(' · '), 'fine'));
  const edges = el('edge-list');
  edges.replaceChildren();
  graph.edges.forEach(edge => {
    const li = node('li');
    li.append(node('strong', graphName(edge.source) + ' → ' + graphName(edge.target)), node('p', edge.relationship + ' · ' + edge.description));
    edges.append(li);
  });
  renderGraphSources();
}
function renderGraphSources() {
  const parent = el('graph-sources');
  parent.replaceChildren();
  if (view !== 'chain' || !graph) return;
  const chosen = graph.nodes.find(n => n.id === selectedNode);
  if (!chosen) return;
  const tile = node('section', undefined, 'provenance-card');
  tile.append(node('p', t('unweighted'), 'mini-kicker'), node('h3', t('graphSource')),
    node('p', graphName(chosen.id) + ' · ' + graph.as_of, 'fine'));
  const ul = node('ul', undefined, 'source-list');
  graph.sources.filter(source => chosen.source_ids.includes(source.id)).forEach(source => {
    const li = node('li'); li.append(link(source.url, source.title + ' ↗')); ul.append(li);
  });
  tile.append(ul, node('p', graph.methodology, 'fine'), node('p', graph.notice, 'fine')); parent.append(tile);
}

function createReplay(preset: Replay): Report | undefined {
  if (!coverage) return;
  const edition = coverage.source;
  const sources = [{ title: t('primarySource'), url: edition.url, retrievedAt: edition.acquired_at,
    details: t('hash') + ': ' + edition.sha256 }];
  const title = t(preset === 'compare' ? 'replayCompare' : preset === 'method' ? 'replayMethod' : 'replaySource');
  let answer: string;
  if (preset === 'compare') {
    const rows = sortRows(activeRows(), 'listed_sites');
    if (!rows.length) return;
    answer = [t('replayCompareIntro'), '', ...rows.map(row =>
      countryName(row.country) + ' (' + row.country + '): ' + t('listed') + ' ' + num(row.listed_sites)
      + ' · ' + t('scheduled') + ' ' + num(row.scheduled_sites) + ' (' + metricString(row, 'scheduled_share_pct')
      + ') · ' + t('iata') + ' ' + num(row.iata_coded_sites)), '', t('flagCaveat')].join('\n');
  } else if (preset === 'method') answer = t('replayMethodText');
  else answer = [t('replaySourceNote'), '',
    t('acquired') + ': ' + edition.acquired_at,
    t('hash') + ': ' + edition.sha256,
    t('auditRows') + ': ' + num(coverage.audit.total_rows) + ' · ' + t('auditIncluded') + ': ' + num(coverage.audit.included) +
    ' · ' + t('auditClosed') + ': ' + num(coverage.audit.closed),
    t('auditScope')].join('\n');
  return {question: title, answer, mode: 'replay', evidence: sources, edition};
}

function modeLabel(which: Mode) { return t(which === 'replay' ? 'replayBadge' : 'agentBadge'); }
function renderMode() {
  el('mode-replay').setAttribute('aria-pressed', String(mode === 'replay'));
  el('mode-agent').setAttribute('aria-pressed', String(mode === 'agent'));
  revealed('replay-form', mode === 'replay');
  revealed('research', mode === 'agent');
  const badge = el('research-mode-badge');
  badge.textContent = modeLabel(mode);
  badge.className = 'pill ' + mode;
  const connection = el('connection');
  connection.hidden = mode === 'replay';
  connection.textContent = t(configured === true ? 'agentReady' : configured === false ? 'agentMissing' : checkFinished ? 'agentUnknown' : 'agentChecking');
  el<HTMLButtonElement>('ask').disabled = Boolean(active) || configured === false;
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-replay]')) b.disabled = !coverage;
  revealed('cancel', Boolean(active));
  form.setAttribute('aria-busy', String(Boolean(active)));
  renderProgress();
}
function displayError(key?: Term) { errorText = key; renderProgress(); }
function renderProgress() {
  const steps = el('stages');
  steps.replaceChildren();
  steps.hidden = !progress.length || mode !== 'agent';
  for (const [index, stage] of progress.entries()) {
    const step = node('li', t(stage));
    if (active && index === progress.length - 1) step.setAttribute('aria-current', 'step');
    steps.append(step);
  }
  el('status').textContent = statusText ? t(statusText) : '';
  el('error').textContent = errorText ? t(errorText) : '';
  revealed('error', Boolean(errorText));
}
function addCitations(elem: HTMLElement, text: string, count: number) {
  let from = 0;
  for (const m of text.matchAll(/\[([1-9][0-9]?)\]/g)) {
    const n = Number(m[1]);
    if (n > count || m.index === undefined) continue;
    elem.append(document.createTextNode(text.slice(from, m.index)));
    const b = node('button', m[0], 'citation');
    b.type = 'button';
    b.setAttribute('aria-label', t('evidence') + ' ' + n);
    b.addEventListener('click', () => document.getElementById('evidence-' + n)?.focus());
    elem.append(b);
    from = m.index + m[0].length;
  }
  elem.append(document.createTextNode(text.slice(from)));
}
function renderEvidence() {
  const parent = el('agent-sources');
  parent.replaceChildren();
  const report = optional[mode];
  parent.hidden = view !== 'research' || !report;
  if (parent.hidden || !report) return;
  const tile = node('section', undefined, 'provenance-card');
  tile.append(node('p', modeLabel(report.mode), 'mini-kicker'), node('h3', t('evidence')));
  const ol = node('ol', undefined, 'source-list');
  for (const [index, evidence] of report.evidence.entries()) {
    const li = node('li');
    li.id = 'evidence-' + (index + 1); li.tabIndex = -1;
    li.append(link(evidence.url, evidence.title + ' ↗'));
    if (evidence.retrievedAt) li.append(node('p', t('acquired') + ': ' + evidence.retrievedAt, 'fine'));
    if (evidence.details) li.append(node('p', evidence.details, 'fine source-detail'));
    ol.append(li);
  }
  tile.append(ol.childElementCount ? ol : node('p', t('noLinks'), 'fine'));
  parent.append(tile);
}
function renderReport() {
  const report = optional[mode];
  revealed('result', Boolean(report));
  const content = el('answer');
  content.replaceChildren();
  if (report) {
    el('result-mode').textContent = modeLabel(report.mode);
    el('result-mode').className = 'pill ' + report.mode;
    content.append(node('p', report.question, 'report-question'));
    for (const line of report.answer.split(/\n{2,}/)) {
      if (!line.trim()) continue;
      const p = node('p');
      addCitations(p, line, report.evidence.length);
      content.append(p);
    }
  }
  renderEvidence();
}
function setMode(value: Mode) {
  if (mode !== value) {
    if (active) { active.abort(); active = undefined; }
    statusText = undefined;
    errorText = undefined;
    progress = [];
  }
  mode = value; renderMode(); renderReport();
}
function friendlyError(value: unknown): Term {
  const code = typeof value === 'string' ? value.toLowerCase() : '';
  if (/timeout|timed.out/.test(code)) return 'timeout';
  if (/config|missing.model|model.missing|no.model/.test(code)) return 'agentMissing';
  if (/no_evidence/.test(code)) return 'noEvidence';
  if (/busy/.test(code)) return 'busy';
  if (/upstream|provider|unavailable/.test(code)) return 'unavailable';
  if (/invalid|validation|bad.request/.test(code)) return 'invalid';
  return 'resultError';
}
function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], {type: mime}));
  const a = node('a'); a.download = filename; a.href = url; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const value = question.value.trim();
  if (!value || mode !== 'agent' || active || configured === false) return;
  optional.agent = undefined;
  statusText = 'noStages'; errorText = undefined; progress = [];
  const controller = new AbortController();
  active = controller;
  renderMode(); renderReport();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
  try {
    const response = await fetch('/api/chat/stream', {
      method: 'POST', headers: { 'Content-Type':'application/json', 'Accept':'text/event-stream' },
      body: JSON.stringify({question:value}), signal: controller.signal,
    });
    if (active !== controller) return;
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      statusText = undefined;
      const code = error?.error?.code ?? (response.status === 504 ? 'timeout' : response.status === 503 ? 'unavailable' : undefined);
      displayError(friendlyError(code)); return;
    }
    if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream')) throw new Error('non_sse');
    let ended = false;
    for await (const {event, payload} of readEvents(response.body)) {
      if (active !== controller) return;
      const obj = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (event === 'stage') {
        const stage = typeof obj.stage === 'string' && Object.hasOwn(stageTitles, obj.stage) ? stageTitles[obj.stage] : undefined;
        if (stage && progress[progress.length - 1] !== stage) { progress.push(stage); statusText = stage; renderProgress(); }
      } else if (event === 'result') {
        optional.agent = parseAgentResult(payload, value);
        statusText = 'completed'; ended = true; renderReport(); break;
      } else if (event === 'error') {
        const err = obj.error && typeof obj.error === 'object' ? obj.error as Record<string, unknown> : {};
        statusText = undefined; displayError(friendlyError(err.code)); ended = true; break;
      }
    }
    if (!ended) throw new Error('incomplete_stream');
  } catch {
    if (active !== controller) return;
    statusText = undefined;
    if (timedOut) displayError('timeout');
    else if (controller.signal.aborted) statusText = 'cancelled';
    else displayError('resultError');
  } finally {
    clearTimeout(timer);
    if (active === controller) { active = undefined; renderMode(); }
  }
});

for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-view]')) b.addEventListener('click', () => setView(b.dataset.view as View));
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-metric]')) b.addEventListener('click', () => { metric = b.dataset.metric as Metric; renderCoverage(); });
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-replay]')) b.addEventListener('click', () => {
  replayPreset = b.dataset.replay as Replay; optional.replay = createReplay(replayPreset);
  errorText = optional.replay ? undefined : 'emptySelection'; statusText = optional.replay ? 'completed' : undefined;
  renderProgress(); renderReport();
});
input.addEventListener('input', () => renderCountries());
el('reset-selection').addEventListener('click', () => {
  selected = new Set(chosenDefault.filter(code => coverage?.countries.some(row => row.country === code)));
  input.value = ''; renderCountries(); renderCoverage();
  if (replayPreset) { optional.replay = createReplay(replayPreset); renderReport(); }
});
el('mode-replay').addEventListener('click', () => setMode('replay'));
el('mode-agent').addEventListener('click', () => setMode('agent'));
el('cancel').addEventListener('click', () => {
  active?.abort(); active = undefined;
  statusText = 'cancelled'; errorText = undefined; renderMode(); question.focus();
});
el('sample').addEventListener('click', () => { question.value = t('exampleQuestion'); question.focus(); });
el('language').addEventListener('click', () => {
  language = language === 'en' ? 'zh-CN' : 'en';
  save('icerx.aviation.lang', language); applyLanguage();
});
el('theme').addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  save('icerx.aviation.theme', theme); applyTheme();
});
el('export-markdown').addEventListener('click', () => { const report = optional[mode]; if (report) download('icerx-aviation-' + mode + '.md', markdownReport(report), 'text/markdown;charset=utf-8'); });
el('export-json').addEventListener('click', () => { const report = optional[mode]; if (report) download('icerx-aviation-' + mode + '.json', JSON.stringify({schema_version: '1', ...report}, undefined, 2) + '\n', 'application/json'); });
el('print').addEventListener('click', () => { if (optional[mode]) window.print(); });

async function health() {
  if (staticPreview) return;
  try {
    const res = await fetch('/api/health', {signal: AbortSignal.timeout(7000)});
    const result = res.ok ? await res.json() : null;
    if (result?.status === 'ok' && typeof result.agentConfigured === 'boolean') configured = result.agentConfigured;
  } catch { /* Replay is independent of the server. */ }
  checkFinished = true; renderMode();
}
async function loadStatic() {
  await Promise.all([
    fetch(assetRoot + 'demo/coverage.json', {signal: AbortSignal.timeout(12000)}).then(async res => {
      if (!res.ok) throw new Error('missing_coverage');
      coverage = parseCoverage(await res.json());
      selected = new Set(chosenDefault.filter(code => coverage!.countries.some(row => row.country === code)));
      if (!selected.size) selected.add(coverage.countries[0].country);
    }).catch(() => { coverageError = true; }).finally(() => { renderCountries(); renderCoverage(); renderEdition(); renderMode(); }),
    fetch(assetRoot + 'demo/value-chain.json', {signal: AbortSignal.timeout(12000)}).then(async res => {
      if (!res.ok) throw new Error('missing_chain');
      graph = parseGraph(await res.json());
    }).catch(() => { graphError = true; }).finally(() => renderGraph()),
  ]);
}
applyLanguage();
setView('coverage');
void loadStatic();
void health();
