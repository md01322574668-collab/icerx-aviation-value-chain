import { researchStream } from '../api/client';
import { markdownReport, parseAgentResult, readEvents, sortRows } from '../contracts';
import type { Report } from '../contracts';
import type { Term } from '../i18n';
import type { Mode, Replay } from '../state/store';
import { s } from '../state/store';
import { countryName, modeLabel, num, t } from '../ui/labels';
import { el, node, revealed } from '../ui/dom';
import { activeRows, metricString } from './CoverageView';
import { renderEvidence } from './ProvenanceDrawer';

const stageTitles: Record<string, Term> = {
  planning: 'planning', fetching_snapshot: 'toolCoverage', auditing_provenance: 'review', synthesizing: 'finalizing', 'tool:country_coverage': 'toolCoverage', 'tool:coverage_methodology': 'toolMethod',
  'tool:edition_availability': 'toolEditions', review: 'review', finalizing: 'finalizing',
};
const question = el<HTMLTextAreaElement>('question');
const form = el<HTMLFormElement>('research');
function createReplay(preset: Replay): Report | undefined {
  if (!s.coverage) return;
  const edition = s.coverage.source;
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
    t('auditRows') + ': ' + num(s.coverage.audit.total_rows) + ' · ' + t('auditIncluded') + ': ' + num(s.coverage.audit.included) +
    ' · ' + t('auditClosed') + ': ' + num(s.coverage.audit.closed),
    t('auditScope')].join('\n');
  return {question: title, answer, mode: 'replay', evidence: sources, edition};
}
export function renderMode() {
  el('mode-replay').setAttribute('aria-pressed', String(s.mode === 'replay'));
  el('mode-agent').setAttribute('aria-pressed', String(s.mode === 'agent'));
  revealed('replay-form', s.mode === 'replay');
  revealed('research', s.mode === 'agent');
  const badge = el('research-mode-badge');
  badge.textContent = modeLabel(s.mode);
  badge.className = 'pill ' + s.mode;
  const connection = el('connection');
  connection.hidden = s.mode === 'replay';
  connection.textContent = t(s.configured === true ? 'agentReady' : s.configured === false ? 'agentMissing' : s.checkFinished ? 'agentUnknown' : 'agentChecking');
  el<HTMLButtonElement>('ask').disabled = Boolean(s.active) || s.configured === false;
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-replay]')) b.disabled = !s.coverage;
  revealed('cancel', Boolean(s.active));
  form.setAttribute('aria-busy', String(Boolean(s.active)));
  renderProgress();
  renderDraft();
}
function renderDraft() {
  if (!document.getElementById('stream-draft')) {
    const wrap=node('section',undefined,'stream-preview');wrap.id='stream-draft';wrap.hidden=true;
    const head=node('h3');head.id='stream-draft-heading';wrap.setAttribute('aria-labelledby',head.id);
    const draft=node('pre');draft.id='stream-draft-text';wrap.append(head,draft);el('result').before(wrap);
  }
  revealed('stream-draft',s.mode==='agent' && Boolean(s.active && s.partialAgentText && !s.optional.agent));
  el('stream-draft-heading').textContent=t('streamDraft');
  el('stream-draft-text').textContent=s.partialAgentText;
}
function displayError(key?: Term) { s.errorText = key; renderProgress(); }
function renderProgress() {
  const steps = el('stages');
  steps.replaceChildren();
  steps.hidden = !s.progress.length || s.mode !== 'agent';
  for (const [index, stage] of s.progress.entries()) {
    const step = node('li', t(stage));
    if (s.active && index === s.progress.length - 1) step.setAttribute('aria-current', 'step');
    steps.append(step);
  }
  el('status').textContent = s.statusText ? t(s.statusText) : '';
  el('error').textContent = s.errorText ? t(s.errorText) : '';
  revealed('error', Boolean(s.errorText));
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
export function renderReport() {
  const report = s.optional[s.mode];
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
  if (s.mode !== value) {
    if (s.active) { s.active.abort(); s.active = undefined; }
    s.statusText = undefined;
    s.errorText = undefined;
    s.progress = []; s.partialAgentText = ''; s.partialEvidence = [];
  }
  s.mode = value; renderMode(); renderReport();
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

export function bindResearch() {
form.addEventListener('submit', async e => {
  e.preventDefault();
  const value = question.value.trim();
  if (!value || s.mode !== 'agent' || s.active || s.configured === false) return;
  s.optional.agent = undefined;
  s.statusText = 'noStages'; s.errorText = undefined; s.progress = [];
  s.partialAgentText = ''; s.partialEvidence = [];
  const controller = new AbortController();
  s.active = controller;
  renderMode(); renderReport();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
  try {
    const response = await researchStream(value, controller.signal);
    if (s.active !== controller) return;
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      s.statusText = undefined;
      const code = error?.error?.code ?? (response.status === 504 ? 'timeout' : response.status === 503 ? 'unavailable' : undefined);
      displayError(friendlyError(code)); return;
    }
    if (!response.body || !response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream')) throw new Error('non_sse');
    let ended = false;
    for await (const {event, payload} of readEvents(response.body)) {
      if (s.active !== controller) return;
      const obj = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (event === 'stage') {
        const stage = typeof obj.stage === 'string' && Object.hasOwn(stageTitles, obj.stage) ? stageTitles[obj.stage] : undefined;
        if (stage && s.progress[s.progress.length - 1] !== stage) { s.progress.push(stage); s.statusText = stage; renderProgress(); }
      } else if (event === 'snapshot') {
        // Snapshot evidence is provisional until the final report is validated.
        s.partialEvidence = parseAgentResult({mode:'agent',answer:'preview',evidence:obj.evidence}, value).evidence;
        renderEvidence();
      } else if (event === 'delta') {
        if (typeof obj.text !== 'string' || s.partialAgentText.length + obj.text.length > 150_000) throw new Error('bad_delta');
        s.partialAgentText += obj.text;
        renderDraft();
      } else if (event === 'result' || event === 'done') {
        s.optional.agent = parseAgentResult(payload, value);
        s.statusText = 'completed'; ended = true; renderReport(); break;
      } else if (event === 'error') {
        const err = obj.error && typeof obj.error === 'object' ? obj.error as Record<string, unknown> : {};
        s.statusText = undefined; displayError(friendlyError(err.code)); ended = true; break;
      }
    }
    if (!ended) throw new Error('incomplete_stream');
  } catch {
    if (s.active !== controller) return;
    s.statusText = undefined;
    if (timedOut) displayError('timeout');
    else if (controller.signal.aborted) s.statusText = 'cancelled';
    else displayError('resultError');
  } finally {
    clearTimeout(timer);
    if (s.active === controller) { s.active = undefined; s.partialAgentText = ''; s.partialEvidence = []; renderMode(); renderEvidence(); }
  }
});
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-replay]')) b.addEventListener('click', () => {
  s.replayPreset = b.dataset.replay as Replay; s.optional.replay = createReplay(s.replayPreset);
  s.errorText = s.optional.replay ? undefined : 'emptySelection'; s.statusText = s.optional.replay ? 'completed' : undefined;
  renderProgress(); renderReport();
});
el('mode-replay').addEventListener('click', () => setMode('replay'));
el('mode-agent').addEventListener('click', () => setMode('agent'));
el('cancel').addEventListener('click', () => {
  s.active?.abort(); s.active = undefined; s.partialAgentText = ''; s.partialEvidence = [];
  s.statusText = 'cancelled'; s.errorText = undefined; renderMode(); renderEvidence(); question.focus();
});
el('sample').addEventListener('click', () => { question.value = t('exampleQuestion'); question.focus(); });
el('export-markdown').addEventListener('click', () => { const report = s.optional[s.mode]; if (report) download('icerx-aviation-' + s.mode + '.md', markdownReport(report), 'text/markdown;charset=utf-8'); });
el('export-json').addEventListener('click', () => { const report = s.optional[s.mode]; if (report) download('icerx-aviation-' + s.mode + '.json', JSON.stringify({schema_version: '1', ...report}, undefined, 2) + '\n', 'application/json'); });
el('print').addEventListener('click', () => { if (s.optional[s.mode]) window.print(); });
}

export function refreshReplay() { if (!s.replayPreset) return; s.optional.replay = createReplay(s.replayPreset); renderReport(); }
