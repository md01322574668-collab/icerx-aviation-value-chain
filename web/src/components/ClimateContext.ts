import { bundle } from '../api/client';
import { parseClimate, type Climate } from '../data-context.js';
import { el, link, node } from '../ui/dom';
import { num, t } from '../ui/labels';

let phase: 'idle'|'loading'|'ready'|'error' = 'idle';
let climate: Climate | undefined;

export function renderClimate() {
  const container = el('climate-content');
  container.replaceChildren();
  if (phase === 'idle') return;
  container.append(node('p', t('climateScope'), 'fine'));
  if (!climate) {
    container.append(node('p', t(phase === 'loading' ? 'climateLoading' : 'climateUnavailable'), 'fine'));
    return;
  }
  container.append(link(climate.source_url, 'NOAA NCEI ↗'), node('p', t('acquired') + ': ' + climate.acquired_at, 'fine'),
    node('code', climate.sha256, 'checksum'));
  const wrap = node('div', undefined, 'table-scroll');
  const table = node('table');
  table.append(node('caption', t('climateHistorical'), 'visually-hidden'));
  const head = table.createTHead().insertRow();
  for (const title of [t('month'), t('temperature')]) {
    const h = node('th', title); h.scope = 'col'; head.append(h);
  }
  const body = table.createTBody();
  // Most recent month first; never interpolate gaps or infer operational risk.
  for (const point of [...climate.series].reverse()) {
    const row = body.insertRow();
    row.insertCell().textContent = point.month;
    row.insertCell().textContent = num(point.value, 2);
  }
  wrap.append(table); container.append(wrap);
}
export function bindClimate() {
  const panel = el<HTMLDetailsElement>('climate-panel');
  panel.addEventListener('toggle', () => {
    if (!panel.open || phase !== 'idle') return;
    phase = 'loading'; renderClimate();
    void bundle('climate').then(parseClimate).then(value => { climate = value; phase = 'ready'; })
      .catch(() => { phase = 'error'; }).finally(renderClimate);
  });
}
