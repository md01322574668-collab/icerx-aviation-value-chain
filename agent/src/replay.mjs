// An explicit model-free demonstration derived from the same vetted frozen
// national aggregate asset served by the static demo. No downloads, model calls,
// question interpretation, or user-controlled files are involved.
import { open } from 'node:fs/promises';
import { validateCoverageReport } from './research.mjs';

const FROZEN = new URL('../../web/public/demo/coverage.json', import.meta.url);
const MAX_BYTES = 64 * 1024;
export const REPLAY_ID = 'country-coverage';

export async function runReplay(id, {signal} = {}) {
  if (id !== REPLAY_ID) throw new TypeError('Unknown built-in replay');
  signal?.throwIfAborted();
  const f = await open(FROZEN, 'r');
  let raw;
  try {
    const info = await f.stat();
    if (!info.isFile() || info.size <= 0 || info.size > MAX_BYTES) throw new Error('Invalid frozen coverage asset');
    const bounded = Buffer.alloc(MAX_BYTES + 1);
    let offset = 0;
    while (offset <= MAX_BYTES) {
      const {bytesRead} = await f.read(bounded, offset, bounded.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (!offset || offset > MAX_BYTES) throw new Error('Invalid frozen coverage size');
    raw = JSON.parse(bounded.subarray(0, offset).toString('utf8'));
  } finally {
    await f.close();
  }
  signal?.throwIfAborted();
  const countries = ['CA','AU'];
  if (raw.mode !== 'offline_cache' || !Array.isArray(raw.countries)) throw new Error('Invalid frozen coverage mode');
  const verified = validateCoverageReport({...raw,
    countries:raw.countries.filter((item) => countries.includes(item?.country)), missing_countries:[]},
  countries);
  const format = new Intl.NumberFormat('en-US');
  const answer = [
    '### Frozen inventory comparison: Canada and Australia',
    '',
    `This is a **model-free replay** of one public OurAirports edition acquired on ${verified.provenance.retrievedAt.slice(0,10)} UTC. No live data or model was consulted for this report.`,
    '',
    ...verified.countries.map((row) => `- **${row.country === 'CA' ? 'Canada' : 'Australia'}:** ${format.format(row.listed_sites)} listed eligible sites; ${format.format(row.scheduled_sites)} catalogued with a scheduled-service flag (${row.scheduled_share_pct.toFixed(2)}% of listed sites).`),
    '',
    'These are catalog records, not passenger counts, flight activity, or a complete infrastructure census.',
  ].join('\n');
  return {
    answer,
    evidence:[{
      title:'OurAirports frozen aggregate edition',
      url:verified.provenance.url,
      retrievedAt:verified.provenance.retrievedAt,
      details:{mode:'offline_cache', editionSha256:verified.provenance.sha256, countries},
    }],
  };
}
