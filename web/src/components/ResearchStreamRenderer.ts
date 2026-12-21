import { s } from '../state/store';
import type { Term } from '../i18n';
import { modeLabel, t } from '../ui/labels';
import { el, node, revealed } from '../ui/dom';
import { renderEvidence } from './ProvenanceDrawer';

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
  el('research').setAttribute('aria-busy', String(Boolean(s.active)));
  renderProgress();
  renderDraft();
}
export function renderDraft() {
  if (!document.getElementById('stream-draft')) {
    const wrap=node('section',undefined,'stream-preview');wrap.id='stream-draft';wrap.hidden=true;
    const head=node('h3');head.id='stream-draft-heading';wrap.setAttribute('aria-labelledby',head.id);
    const draft=node('pre');draft.id='stream-draft-text';wrap.append(head,draft);el('result').before(wrap);
  }
  revealed('stream-draft',s.mode==='agent' && Boolean(s.active && s.partialAgentText && !s.optional.agent));
  el('stream-draft-heading').textContent=t('streamDraft');
  el('stream-draft-text').textContent=s.partialAgentText;
}
export function displayError(key?: Term) { s.errorText = key; renderProgress(); }
export function renderProgress() {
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
