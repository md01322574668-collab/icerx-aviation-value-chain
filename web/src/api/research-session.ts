import { parseAgentResult, readEvents } from '../contracts';
import type { Evidence, Report } from '../contracts';
import type { Term } from '../i18n';
import { researchStream } from './client';

const stages: Readonly<Record<string, Term>> = {
  planning:'planning', fetching_snapshot:'toolCoverage', auditing_provenance:'review',
  synthesizing:'finalizing', 'tool:country_coverage':'toolCoverage',
  'tool:coverage_methodology':'toolMethod', 'tool:edition_availability':'toolEditions',
  review:'review', finalizing:'finalizing',
};

export class ResearchFailure extends Error {
  constructor(readonly term: Term) { super(term); }
}

function errorTerm(value: unknown): Term {
  const code = typeof value === 'string' ? value.toLowerCase() : '';
  if (/timeout|timed.out/.test(code)) return 'timeout';
  if (/config|missing.model|model.missing|no.model/.test(code)) return 'agentMissing';
  if (/no_evidence/.test(code)) return 'noEvidence';
  if (/busy/.test(code)) return 'busy';
  if (/upstream|provider|unavailable/.test(code)) return 'unavailable';
  if (/invalid|validation|bad.request/.test(code)) return 'invalid';
  return 'resultError';
}
function record(value: unknown): Record<string,unknown> {
  return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
interface Callbacks {
  stage(key: Term): void;
  evidence(evidence: Evidence[]): void;
  draft(text: string): void;
}
export async function runResearch(question: string, signal: AbortSignal, callbacks: Callbacks): Promise<Report> {
  const response=await researchStream(question,signal);
  if(!response.ok){
    const error=record(await response.json().catch(()=>null));
    const code=record(error.error).code ?? (response.status===504?'timeout':response.status===503?'unavailable':undefined);
    throw new ResearchFailure(errorTerm(code));
  }
  if(!response.body||!response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream'))
    throw new ResearchFailure('resultError');
  let draft='';
  for await(const {event,payload} of readEvents(response.body)){
    signal.throwIfAborted();
    const obj=record(payload);
    if(event==='stage' && typeof obj.stage==='string' && Object.hasOwn(stages,obj.stage)){
      callbacks.stage(stages[obj.stage]);
    } else if(event==='snapshot'){
      // This frame remains provisional until the final validated report arrives.
      callbacks.evidence(parseAgentResult({mode:'agent',answer:'preview',evidence:obj.evidence},question).evidence);
    } else if(event==='delta'){
      if(typeof obj.text!=='string'||draft.length+obj.text.length>150_000)throw new ResearchFailure('resultError');
      draft+=obj.text; callbacks.draft(draft);
    } else if(event==='done'||event==='result'){
      return parseAgentResult(payload,question);
    } else if(event==='error'){
      throw new ResearchFailure(errorTerm(record(obj.error).code));
    }
  }
  throw new ResearchFailure('resultError');
}
