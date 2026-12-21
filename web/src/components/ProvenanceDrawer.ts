import { s } from '../state/store';
import { countryName, graphName, modeLabel, num, t } from '../ui/labels';
import { el, link, node } from '../ui/dom';
import type { Term } from '../i18n';

const auditTitles: Record<string, Term> = {
  total_rows: 'auditRows', included: 'auditIncluded', closed: 'auditClosed', invalid_country: 'auditCountry',
  invalid_identifier: 'auditId', unknown_type: 'auditType', duplicate_identifier: 'auditDuplicate',
};
export function renderEdition() {
  const target = el('edition');
  target.replaceChildren();
  const source = s.coverage?.source;
  if (!source) { target.append(node('p', t(s.coverageError ? 'coverageError' : 'editionAwait'), 'fine')); return; }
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
    if (s.coverage && Object.hasOwn(s.coverage.audit, key)) audit.append(node('dt', t(label)), node('dd', num(s.coverage.audit[key])));
  });
  more.append(dl, node('h4', t('sourceAudit')), audit, node('p', t('auditScope'), 'fine'));
  tile.append(more); target.append(tile);
}

export function renderGraphSources() {
  const parent = el('graph-sources');
  if (s.view === 'chain' && s.chainView === 'scenario') return;
  parent.replaceChildren();
  if (s.view !== 'chain' || !s.graph) return;
  const chosen = s.graph.nodes.find(n => n.id === s.selectedNode);
  if (!chosen) return;
  const tile = node('section', undefined, 'provenance-card');
  const edge=s.selectedEdge;
  tile.id='chain-provenance-card'; tile.tabIndex=-1;
  tile.append(node('p', t('unweighted'), 'mini-kicker'), node('h3', t(edge ? 'selectedRelationship' : 'graphSource')),
    node('p', (edge ? graphName(edge.source)+' → '+graphName(edge.target) : graphName(chosen.id))+' · '+s.graph.as_of, 'fine'));
  const ul = node('ul', undefined, 'source-list');
  s.graph.sources.filter(source => (edge?.source_ids ?? chosen.source_ids).includes(source.id)).forEach(source => {
    const li = node('li'); li.append(link(source.url, source.title + ' ↗')); ul.append(li);
  });
  tile.append(ul, node('p', s.graph.methodology, 'fine'), node('p', s.graph.notice, 'fine')); parent.append(tile);
}

export function renderEvidence() {
  const parent = el('agent-sources');
  parent.replaceChildren();
  const report = s.optional[s.mode];
  const preview = s.mode==='agent' && s.active ? s.partialEvidence : [];
  parent.hidden = s.view !== 'research' || (!report && !preview.length);
  if (parent.hidden) return;
  const tile = node('section', undefined, 'provenance-card');
  tile.append(node('p', modeLabel(s.mode), 'mini-kicker'), node('h3', t('evidence')));
  if(!report)tile.append(node('p',t('streamEvidence'),'fine'));
  const ol = node('ol', undefined, 'source-list');
  for (const [index, evidence] of (report?.evidence ?? preview).entries()) {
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
