import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { COMMERCIAL_METHOD_URL, normalizeCommercialAssumptions } from './commercial.mjs';
import { REPLAY_ID, runReplay } from './replay.mjs';

const MAX_BODY = 8192;
const MAX_QUESTION = 1000;
const MAX_ANSWER = 12000;
const SOURCE_HOSTS = new Set(['ourairports.com', 'davidmegginson.github.io', 'github.com']);

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, {status, code});
  }
}

function json(res, status, data, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

// Message text is entirely server-owned. Model deltas, arguments, prompts,
// provider errors and review drafts never enter the progress channel.
const PROGRESS = Object.freeze({
  planning: 'Checking the question and preparing an aggregate research plan.',
  'tool:country_coverage': 'Looking up national inventory coverage.',
  'tool:coverage_methodology': 'Checking inventory definitions and limitations.',
  'tool:edition_availability': 'Checking historical edition availability.',
  review: 'Checking the draft against the collected evidence.',
  finalizing: 'Preparing the evidence-backed response.',
});

const RESEARCH_PROGRESS = Object.freeze({
  planning: 'Checking the question and preparing an aggregate research plan.',
  fetching_snapshot: 'Reading the bounded aggregate source or assumption calculation.',
  auditing_provenance: 'Checking evidence provenance before publication.',
  synthesizing: 'Publishing the verified response.',
});

function researchStage(stage) {
  if (stage === 'planning') return stage;
  if (stage === 'review') return 'auditing_provenance';
  if (['tool:country_coverage','tool:coverage_methodology','tool:edition_availability',
       'tool:unit_economics','tool:fuel_cost_sensitivity'].includes(stage)) return 'fetching_snapshot';
  return null;
}

function sendEvent(res, type, payload) {
  if (res.destroyed || res.writableEnded) return false;
  return res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function startStream(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-accel-buffering': 'no',
    'x-content-type-options': 'nosniff',
  });
  res.flushHeaders();
}

function readQuestion(req, research = false) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) {
    req.resume();
    throw new ApiError(415, 'unsupported_media_type', 'Use application/json.');
  }
  if (Number(req.headers['content-length']) > MAX_BODY) {
    req.resume();
    throw new ApiError(413, 'payload_too_large', 'The question payload is too large.');
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const tooLarge = () => new ApiError(413, 'payload_too_large', 'The question payload is too large.');
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        chunks.length = 0;
        reject(tooLarge());
      } else {
        chunks.push(chunk);
      }
    });
    req.once('aborted', () => reject(new ApiError(400, 'invalid_request', 'The request was interrupted.')));
    req.once('error', () => reject(new ApiError(400, 'invalid_request', 'The request could not be read.')));
    req.once('end', () => {
      if (size > MAX_BODY) return reject(tooLarge());
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('shape');
        if (research && data.mode === 'replay' && data.replayId === REPLAY_ID &&
            Object.keys(data).length === 2) {
          return resolve({mode:'replay', replayId:REPLAY_ID});
        }
        if (research ? (data.mode !== 'live' || Object.keys(data).some((key) =>
          !['mode','question','assumptions'].includes(key))) : Object.keys(data).length !== 1) throw new Error('shape');
        if (typeof data.question !== 'string' ||
            !data.question.trim() || data.question.length > MAX_QUESTION) {
          throw new Error('shape');
        }
        let assumptions;
        if (research && Object.hasOwn(data, 'assumptions')) {
          try { assumptions = normalizeCommercialAssumptions(data.assumptions); }
          catch { return reject(new ApiError(400, 'invalid_assumptions', 'Provide a complete, bounded set of commercial assumptions.')); }
        }
        resolve({mode:'live',question:data.question.trim(),assumptions});
      } catch {
        reject(new ApiError(400, research ? 'invalid_research_request' : 'invalid_question',
          research ? 'Select live with one question, or valid explicit replay.' : 'Provide one question of 1 to 1000 characters.'));
      }
    });
  });
}

function cleanEvidence(evidence) {
  if (!Array.isArray(evidence)) return [];
  return evidence.slice(0, 12).flatMap((item) => {
    if (!item || typeof item.title !== 'string' || typeof item.url !== 'string') return [];
    if (item.url === COMMERCIAL_METHOD_URL) {
      return [{title:'Operator-supplied commercial assumptions (not observations)', url:COMMERCIAL_METHOD_URL,
        details:'Aggregate deterministic calculation from the submitted assumptions; not measured airline finances.'}];
    }
    try {
      const url = new URL(item.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !SOURCE_HOSTS.has(url.hostname) || url.search || url.hash ||
          (url.hostname === 'github.com' && !url.pathname.startsWith('/davidmegginson/ourairports-data'))) return [];
      const record = { title: item.title.slice(0, 120), url: url.href };
      if (typeof item.retrievedAt === 'string') record.retrievedAt = item.retrievedAt.slice(0, 80);
      if (typeof item.details === 'string') record.details = item.details.slice(0, 600);
      else if (item.details && typeof item.details === 'object' && !Array.isArray(item.details)) {
        const {mode, editionSha256, countries, missingCountries} = item.details;
        const codes = (value) => Array.isArray(value) ? value.filter((x) => typeof x === 'string' && /^[A-Z]{2}$/.test(x)).slice(0, 8) : [];
        const details = [];
        if (['cache', 'live', 'stale_cache', 'offline_cache'].includes(mode)) details.push('Mode: ' + mode);
        if (typeof editionSha256 === 'string' && /^[a-f0-9]{64}$/.test(editionSha256)) details.push('Edition SHA-256: ' + editionSha256);
        if (codes(countries).length) details.push('Coverage: ' + codes(countries).join(', '));
        if (codes(missingCountries).length) details.push('Missing: ' + codes(missingCountries).join(', '));
        if (details.length) record.details = details.join(' · ');
      }
      return [record];
    } catch { return []; }
  });
}

function enforceHost(req, configuredOrigin) {
  const host = req.headers.host || '';
  const loopbackHost = /^(127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/i.test(host);
  if (!loopbackHost && host !== configuredOrigin?.host) {
    throw new ApiError(403, 'origin_not_allowed', 'This host is not configured for this service.');
  }
  const origin = req.headers.origin;
  if (!origin) return;
  try {
    const parsed = new URL(origin);
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        (origin !== configuredOrigin?.origin && !(loopbackHost && parsed.host === host && /^https?:$/.test(parsed.protocol)))) {
      throw new Error('origin');
    }
  } catch { throw new ApiError(403, 'origin_not_allowed', 'Use the research console on the configured origin.'); }
}

export function createHttpServer({ engine, timeoutMs = 65000, maxActive = 3, publicOrigin } = {}) {
  const configuredOrigin = publicOrigin ? new URL(publicOrigin) : null;
  if (configuredOrigin && (!/^https?:$/.test(configuredOrigin.protocol) ||
      configuredOrigin.username || configuredOrigin.password || configuredOrigin.pathname !== '/' ||
      configuredOrigin.search || configuredOrigin.hash)) throw new Error('AVIATION_PUBLIC_ORIGIN must be an HTTP(S) origin');
  let active = 0;
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    let streaming = false;
    function replyError(status, code, message) {
      const body = {error: {code, message}};
      if (streaming) {
        sendEvent(res, 'error', body);
        if (!res.destroyed && !res.writableEnded) res.end();
        return;
      }
      return json(res, status, body, status === 429 ? {'retry-after': '5'} : {});
    }
    try {
      enforceHost(req, configuredOrigin);
      if (req.url === '/api/health' && req.method === 'GET') {
        return json(res, 200, { status: 'ok', agentConfigured: Boolean(engine?.available) });
      }
      const researchRequested = req.url === '/api/research/stream';
      if (!['/api/chat', '/api/chat/stream', '/api/research/stream'].includes(req.url) || req.method !== 'POST') {
        req.resume();
        return json(res, 404, { error: { code: 'not_found', message: 'Endpoint not found.' } });
      }
      if (!researchRequested && !engine?.available) {
        req.resume();
        throw new ApiError(503, 'model_not_configured', 'The server has not configured a model provider.');
      }
      if (active >= maxActive) {
        req.resume();
        throw new ApiError(429, 'busy', 'All research slots are busy. Try again shortly.');
      }
      active += 1;
      let running = false;
      let timer;
      let heartbeat;
      const controller = new AbortController();
      const disconnected = () => { if (!res.writableEnded) controller.abort(); };
      res.once('close', disconnected);
      try {
        const request = await readQuestion(req, researchRequested);
        if (controller.signal.aborted) return;
        if (request.mode === 'live' && !engine?.available) {
          throw new ApiError(503, 'model_not_configured', 'The server has not configured a model provider.');
        }
        let remainingStageEvents = 8;
        const seen = new Set();
        const emitStage = (raw) => {
          const stage = researchRequested ? researchStage(raw) : raw;
          const messages = researchRequested ? RESEARCH_PROGRESS : PROGRESS;
          if (streaming && !controller.signal.aborted && Object.hasOwn(messages, stage) &&
              (!researchRequested || !seen.has(stage)) && remainingStageEvents > 0 && res.writableLength < 32_768) {
            seen.add(stage);
            remainingStageEvents--;
            sendEvent(res, 'stage', {stage, message:messages[stage]});
          }
        };
        const streamRequested = req.url === '/api/chat/stream' || researchRequested;
        if (streamRequested) {
          startStream(res);
          streaming = true;
          emitStage('planning');
          heartbeat = setInterval(() => {
            if (!res.destroyed && !res.writableEnded && res.writableLength < 32_768) res.write(': keep-alive\n\n');
          }, 12_000);
          heartbeat.unref();
        }
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new ApiError(504, 'timeout', 'The research request took too long.'));
            controller.abort();
          }, timeoutMs);
        });
        running = true;
        const task = Promise.resolve().then(() => {
          if (request.mode === 'replay') {
            emitStage('tool:country_coverage');
            return runReplay(request.replayId, {signal:controller.signal});
          }
          return engine.ask(request.question, {signal:controller.signal,
            ...(request.assumptions ? {assumptions:request.assumptions} : {}),
            ...(streamRequested ? {onProgress:emitStage} : {})});
        }).finally(() => { active -= 1; });
        const result = await Promise.race([task, deadline]);
        if (!result || typeof result.answer !== 'string' || !result.answer.trim() || result.answer.length > MAX_ANSWER) {
          throw new ApiError(502, 'invalid_agent_response', 'The model did not return a usable answer.');
        }
        const body = {answer:result.answer, evidence:cleanEvidence(result.evidence),
          mode:request.mode === 'replay' ? 'replay' : 'agent'};
        if (researchRequested) {
          if (!body.evidence.length) throw new ApiError(502, 'no_evidence', 'No verifiable evidence was returned.');
          if (!controller.signal.aborted) {
            // Data becomes visible only after engine validation and optional model review.
            if (!seen.has('auditing_provenance')) sendEvent(res, 'stage', {
              stage:'auditing_provenance', message:RESEARCH_PROGRESS.auditing_provenance,
            });
            const snapshots = Array.isArray(result.evidence) ? result.evidence.slice(0,12).flatMap((item) => {
              const hash = item?.details?.editionSha256;
              if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return [];
              if (!body.evidence.some((reference) => reference.url === item.url)) return [];
              return [{snapshot_id:hash,source:item.url,hash}];
            }) : [];
            sendEvent(res, 'snapshot', {evidence:body.evidence, snapshots});
            sendEvent(res, 'stage', {stage:'synthesizing', message:RESEARCH_PROGRESS.synthesizing});
            const chars = Array.from(body.answer);
            for (let i = 0; i < chars.length; i += 240) {
              if (res.destroyed || controller.signal.aborted) break;
              sendEvent(res, 'delta', {text:chars.slice(i,i+240).join('')});
            }
            if (!controller.signal.aborted) sendEvent(res, 'done', {...body,reportId:randomUUID()});
          }
          if (!res.destroyed && !res.writableEnded) res.end();
          return;
        }
        if (streaming) {
          // Finalization always follows verification, regardless of the model provider.
          if (!controller.signal.aborted) {
            sendEvent(res, 'stage', {stage: 'finalizing', message: PROGRESS.finalizing});
            sendEvent(res, 'result', body);
          }
          if (!res.destroyed && !res.writableEnded) res.end();
          return;
        }
        return json(res, 200, body);
      } finally {
        clearTimeout(timer);
        clearInterval(heartbeat);
        res.removeListener('close', disconnected);
        if (!running) active -= 1;
      }
    } catch (error) {
      if (error instanceof ApiError) {
        return replyError(error.status, error.code, error.message);
      }
      if (error?.code === 'busy') {
        return replyError(429, 'busy', 'Research slots are busy. Try again shortly.');
      }
      const timedOut = error?.name === 'AbortError' || error?.code === 'timeout';
      const status = timedOut ? 504 : 502;
      const code = timedOut ? 'timeout' : error?.code === 'no_evidence' ? 'no_evidence' : 'upstream_unavailable';
      const message = code === 'no_evidence' ? 'The agent could not verify an answer from the available evidence.'
        : 'The research service could not complete this request.';
      return replyError(status, code, message);
    }
  });
  return server;
}
