import { metricKeys, sortRows } from '../contracts';
import type { Country, Metric } from '../contracts';
import type { Term } from '../i18n';
import { s, chosenDefault } from '../state/store';
import { countryName, num, t } from '../ui/labels';
import { el, node, revealed } from '../ui/dom';

const metricTitles: Record<Metric, Term> = {
  listed_sites: 'listed', scheduled_sites: 'scheduled', iata_coded_sites: 'iata', scheduled_share_pct: 'share',
};
const input = el<HTMLInputElement>('country-search');
let selectionChanged = () => {};

export function activeRows(): Country[] { return s.coverage?.countries.filter(row => s.selected.has(row.country)) ?? []; }
export function renderCountries(refocus?: string) {
  const list = el('countries');
  list.replaceChildren();
  el('selection-count').textContent = s.coverage ? s.selected.size + ' / 6' : '—';
  if (!s.coverage) {
    list.append(node('p', t(s.coverageError ? 'coverageError' : 'loadingCoverage'), 'fine'));
    return;
  }
  const needle = input.value.trim().toLocaleLowerCase(s.language);
  const rows = [...s.coverage.countries].sort((a, b) => countryName(a.country).localeCompare(countryName(b.country), s.language));
  for (const row of rows) {
    const code = row.country;
    const name = countryName(code);
    if (needle && ![code, name].some(key => key.toLocaleLowerCase(s.language).includes(needle))) continue;
    const entry = node('label', undefined, 'country-option');
    const check = node('input');
    check.type = 'checkbox';
    check.id = 'single-country-' + code;
    check.checked = s.selected.has(code);
    check.disabled = !check.checked && s.selected.size >= 6;
    check.addEventListener('change', () => {
      if (check.checked && s.selected.size < 6) s.selected.add(code);
      else s.selected.delete(code);
      renderCountries(code); renderCoverage();
      selectionChanged();
    });
    entry.append(check, node('span', name, 'country-name'), node('code', code));
    list.append(entry);
  }
  if (!list.childElementCount) list.append(node('p', t('noMatch'), 'fine'));
  if (s.selected.size >= 6) list.append(node('p', t('maxCountries'), 'fine'));
  if (refocus) document.getElementById('single-country-' + refocus)?.focus();
}
export function metricString(row: Country, key: Metric) {
  return num(row[key], key === 'scheduled_share_pct' ? 2 : 0) + (key === 'scheduled_share_pct' ? '%' : '');
}
export function renderCoverage() {
  const rows = sortRows(activeRows(), s.metric);
  const chart = el('chart');
  const table = el('coverage-body');
  chart.replaceChildren(); table.replaceChildren();
  el('chart-title').textContent = t(metricTitles[s.metric]);
  el('chart-scale').textContent = rows.length ? t(s.metric === 'scheduled_share_pct' ? 'percentageScale' : 'relative') : '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-metric]')) b.setAttribute('aria-pressed', String(b.dataset.metric === s.metric));
  const state = el('coverage-state');
  state.hidden = rows.length > 0;
  revealed('table-wrap', rows.length > 0);
  state.textContent = !s.coverage ? t(s.coverageError ? 'coverageError' : 'loadingCoverage') : t('emptySelection');
  if (!rows.length) return;
  const max = s.metric === 'scheduled_share_pct' ? 100 : Math.max(1, ...rows.map(row => row[s.metric]));
  rows.forEach((row, index) => {
    const line = node('div', undefined, 'bar-row');
    const label = node('div', undefined, 'bar-label');
    label.append(node('code', row.country), node('span', countryName(row.country)));
    const track = node('span', undefined, 'bar-track');
    const fill = node('span', undefined, 'bar-fill');
    fill.style.width = (100 * row[s.metric] / max) + '%';
    fill.classList.add('bar-' + index);
    track.append(fill);
    line.append(label, track, node('b', metricString(row, s.metric), 'bar-value'));
    chart.append(line);
    const tr = node('tr');
    const heading = node('th', countryName(row.country) + ' (' + row.country + ')');
    heading.scope = 'row';
    tr.append(heading, ...metricKeys.map(k => node('td', metricString(row, k), k === s.metric ? 'emphasis' : undefined)));
    table.append(tr);
  });
}

export function bindCoverage(onSelection: () => void) {
selectionChanged = onSelection;
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-metric]')) b.addEventListener('click', () => { s.metric = b.dataset.metric as Metric; renderCoverage(); });
input.addEventListener('input', () => renderCountries());
el('reset-selection').addEventListener('click', () => {
  s.selected = new Set(chosenDefault.filter(code => s.coverage?.countries.some(row => row.country === code)));
  input.value = ''; renderCountries(); renderCoverage();
  selectionChanged();
});
}
