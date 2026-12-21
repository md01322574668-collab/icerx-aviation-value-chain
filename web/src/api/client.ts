import { parseCoverage, parseGraph } from '../contracts';

const assets = import.meta.env.BASE_URL;

export async function bundle(name: 'coverage' | 'value-chain' | 'economics' | 'climate' | 'bts-demand'): Promise<unknown> {
  const response = await fetch(assets + 'demo/' + name + '.json', {signal: AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('missing_bundle');
  return response.json();
}
export async function frozenCoverage() { return parseCoverage(await bundle('coverage')); }
export async function frozenGraph() { return parseGraph(await bundle('value-chain')); }

export async function agentAvailable(): Promise<boolean | undefined> {
  try {
    const response = await fetch('/api/health', {signal: AbortSignal.timeout(7000)});
    const health = response.ok ? await response.json() : null;
    if (health?.status === 'ok' && typeof health.agentConfigured === 'boolean') return health.agentConfigured;
  } catch { /* Static assets and bundled replay are independent of the Agent. */ }
}

export async function researchStream(question: string, signal: AbortSignal) {
  const request = (path: string, body: object) => fetch(path, {
    method: 'POST',
    headers: {'Content-Type':'application/json','Accept':'text/event-stream'},
    body: JSON.stringify(body), signal,
  });
  const response = await request('/api/research/stream', {mode:'live', question});
  // Only retry an explicitly missing route. Never retry after an accepted/busy/failed live request.
  if (response.status === 404 || response.status === 405) {
    await response.body?.cancel().catch(() => undefined);
    return request('/api/chat/stream', {question});
  }
  return response;
}
