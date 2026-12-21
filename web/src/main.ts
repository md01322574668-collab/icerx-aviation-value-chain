import './style.css';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error('Missing page element: ' + id);
  return found as T;
}

const question = element<HTMLTextAreaElement>('question');
const form = element<HTMLFormElement>('research');
const ask = element<HTMLButtonElement>('ask');
const cancel = element<HTMLButtonElement>('cancel');
const connection = element('connection');
const status = element('status');
const error = element('error');
const result = element('result');
const answer = element('answer');
const evidence = element('evidence');
const noEvidence = element('no-evidence');
let active: AbortController | undefined;
let configured: boolean | undefined;

function showError(message: string) {
  error.textContent = message;
  error.hidden = !message;
}
function setBusy(busy: boolean) {
  ask.disabled = busy || configured === false;
  cancel.hidden = !busy;
  form.setAttribute('aria-busy', String(busy));
}
function clearOutput() {
  result.hidden = true;
  answer.textContent = '';
  evidence.replaceChildren();
  noEvidence.hidden = true;
  showError('');
  status.textContent = '';
}
function safeLink(value: unknown): URL | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch { /* Omit malformed provenance links. */ }
}
type Evidence = { title?: unknown; url?: unknown; details?: unknown; retrievedAt?: unknown };
function renderEvidence(sources: unknown) {
  if (!Array.isArray(sources)) return;
  for (const source of sources as Evidence[]) {
    if (!source || typeof source !== 'object') continue;
    const url = safeLink(source.url);
    if (!url) continue;
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    link.textContent = typeof source.title === 'string' && source.title.trim() ? source.title : url.hostname;
    item.append(link);
    const provenance = document.createElement('small');
    provenance.textContent = url.hostname + (typeof source.retrievedAt === 'string' ? ' · Retrieved ' + source.retrievedAt : '');
    item.append(provenance);
    if (typeof source.details === 'string' && source.details.trim()) {
      const details = document.createElement('p');
      details.textContent = source.details;
      item.append(details);
    }
    evidence.append(item);
  }
}
function friendlyError(code: unknown) {
  const key = typeof code === 'string' ? code.toLowerCase() : '';
  if (/timeout|timed.out/.test(key)) return 'The research service timed out. Try a narrower question or submit again.';
  if (/config|missing.model|model.missing|no.model/.test(key)) return 'No research model is configured on the server.';
  if (/cancel|abort/.test(key)) return 'The research request was cancelled. You can submit it again.';
  if (/no_evidence/.test(key)) return 'The agent could not verify an answer. Try a country-level coverage or methodology question.';
  if (/busy/.test(key)) return 'The research desk is busy. Try again shortly.';
  if (/upstream|provider|unavailable/.test(key)) return 'The upstream research or model service is unavailable. Please try again later.';
  if (/invalid|validation|bad.request/.test(key)) return 'The server rejected this question. Check the wording or shorten it, then try again.';
  return 'The research request failed. Please try again.';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = question.value.trim();
  if (!value || active || configured === false) return;
  clearOutput();
  const controller = new AbortController();
  active = controller;
  setBusy(true);
  status.textContent = 'Researching…';
  let timeout = false;
  const timer = setTimeout(() => { timeout = true; controller.abort(); }, 90000);
  try {
    const response = await fetch('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: value }), signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (active !== controller) return;
    controller.signal.throwIfAborted();
    if (!response.ok || typeof body?.answer !== 'string') {
      const fallback = response.status === 504 ? 'timeout' : response.status >= 500 ? 'upstream' : undefined;
      showError(friendlyError(body?.error?.code ?? fallback));
      status.textContent = '';
      return;
    }
    answer.textContent = body.answer;
    renderEvidence(body.evidence);
    noEvidence.hidden = evidence.childElementCount > 0;
    result.hidden = false;
    status.textContent = 'Research complete.';
  } catch {
    if (active === controller) {
      status.textContent = '';
      if (timeout) showError('The request timed out. Try a narrower question or submit again.');
      else if (controller.signal.aborted) status.textContent = 'Research cancelled.';
      else showError('Could not reach the research service. Check your connection and try again.');
    }
  } finally {
    clearTimeout(timer);
    if (active === controller) {
      active = undefined;
      setBusy(false);
    }
  }
});
cancel.addEventListener('click', () => {
  const controller = active;
  active = undefined;
  controller?.abort();
  setBusy(false);
  status.textContent = 'Research cancelled.';
  question.focus();
});
element('clear').addEventListener('click', () => {
  const controller = active;
  active = undefined;
  controller?.abort();
  setBusy(false);
  question.value = '';
  clearOutput();
  question.focus();
});
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-prompt]')) {
  button.addEventListener('click', () => {
    question.value = button.dataset.prompt ?? '';
    question.focus();
  });
}

async function checkHealth() {
  try {
    const response = await fetch('/api/health', { signal: AbortSignal.timeout(8000) });
    const body = response.ok ? await response.json() : null;
    if (body?.status !== 'ok' || typeof body.agentConfigured !== 'boolean') throw new Error();
    configured = body.agentConfigured;
    connection.textContent = configured ? 'Research agent configured' : 'No research model configured on the server';
    setBusy(Boolean(active));
  } catch {
    connection.textContent = 'Model status unavailable; you can still try a question';
  }
}
void checkHealth();
