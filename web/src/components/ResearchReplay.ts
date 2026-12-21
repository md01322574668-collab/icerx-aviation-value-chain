import { sortRows } from '../contracts';
import type { Report } from '../contracts';
import { s } from '../state/store';
import type { Replay } from '../state/store';
import { countryName, num, t } from '../ui/labels';
import { activeRows, metricString } from './CoverageView';

export function createReplay(preset: Replay): Report | undefined {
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
