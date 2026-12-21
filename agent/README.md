# Aviation research agent

Run `npm ci` in this directory, or use `npm --prefix agent ci` from the repository
root. The agent reads only the national aggregate data API (default
`http://127.0.0.1:8000`) and connects to an explicitly configured model.

## HTTP

`POST /api/chat` returns JSON. `POST /api/chat/stream` takes the same
`{"question":"..."}` input and replies with server-sent events (SSE):

- `stage`: `{stage,message}` with lifecycle labels `planning`,
  `tool:country_coverage`, `tool:coverage_methodology`,
  `tool:edition_availability`, optional `review`, or `finalizing`.
- `result`: the same `{answer,evidence,mode}` payload as the JSON endpoint.
- `error`: the same `{error:{code,message}}` form. Invalid or rejected
  requests before SSE setup return regular non-2xx JSON instead.

This reports progress only, not hidden prompts, intermediate model text or private
reasoning. A response reaches `result` only after the usual evidence and optional
review checks. Configure proxies to leave `/api/chat/stream` unbuffered.

## Research stream

The newer `POST /api/research/stream` validates an explicit mode. Use
`{"mode":"live","question":"Compare Canada and Australia inventory coverage."}`
for the configured model, or select the no-model replay deliberately:

```sh
curl -N http://127.0.0.1:8787/api/research/stream \
  -H 'Content-Type: application/json' \
  -d '{"mode":"replay","replayId":"country-coverage"}'
```

Replay reads the same frozen, attributed public aggregate asset shipped with the
web demo. It always compares Canada and Australia; it does not accept a question,
prepare a live answer, reach the model or change mode when a key is missing.

The stream has these event payloads:

| Event | Payload | Meaning |
|---|---|---|
| `stage` | `{stage,message}` | One of `planning`, `fetching_snapshot`, `auditing_provenance`, `synthesizing`. Fixed lifecycle labels, not a transcript of model reasoning. |
| `snapshot` | `{evidence,snapshots}` | Checked sources. Upstream editions may have `{snapshot_id,source,hash}` entries. The hash is the upstream edition SHA-256, not proof of when individual rows were measured. |
| `delta` | `{text}` | Increment of the finished answer. No draft or model token is streamed before evidence checks and any applicable configured review have passed. |
| `done` | `{answer,evidence,mode,reportId}` | Terminal result. `mode` is `agent` or `replay`. |
| `error` | `{error:{code,message}}` | Terminal failure after headers. No evidence or answer is emitted for an unverified result. |

Before SSE setup, invalid requests and missing live model configuration return
non-2xx JSON with the same error envelope. Existing `/api/chat` and
`/api/chat/stream` retain their previous contracts.

For a hypothetical commercial scenario, supply the exact structured fields
below in a `live` request. The tool never extracts numbers from the model,
inventing defaults or using named airports, aircraft, routes, or operational
events. The two commercial skills use only those submitted inputs:

```json
{
  "mode": "live",
  "question": "What is the generic impact of this fuel cost change?",
  "assumptions": {
    "currency": "USD",
    "unit_revenue": 1000,
    "fuel_shock_bp": 2000,
    "fuel_bp": 2000,
    "aircraft_finance_bp": 1000,
    "infrastructure_bp": 1000,
    "maintenance_bp": 1000,
    "distribution_bp": 1000,
    "carrier_ops_bp": 3000
  }
}
```

Currency is USD, EUR or CNY (no conversion). Unit revenue is 0.01–1,000,000
(maximum two decimals); each of the six integer cost shares is 0–10,000 bp and
their sum is at most 10,000 bp. The integer fuel shock is −10,000 to 20,000 bp.
The result is a calculation under operator assumptions, not airline financial
data, reported profit, a forecast, or operational guidance. If the active
provider is remote, the question and verified tool results can be shared with
that provider in order to generate and verify the report; do not submit
confidential inputs without appropriate permission.

## Read-only MCP

Start the data service and set your MCP client's stdio launch command to `node`
with the absolute path to `agent/src/mcp-server.mjs` as the single argument.
After installing dependencies, the equivalent developer entry point is
`npm --prefix agent run mcp` (use the direct Node command in clients so npm's
banner does not reach the protocol stream).

The client may pass `AVIATION_DATA_BASE_URL` as trusted process environment. The
server advertises three bounded read-only tools: `country_coverage`,
`coverage_methodology`, `edition_availability`. These tools share the same
aggregate service and sanitization rules as the chat agent. MCP does not load
model credentials or require an AI provider; launch it with only the environment
it needs. The historical edition tool returns a limitation because no national
historical archive is configured. MCP is stdio rather than a public listener.

## Optional compatible model profiles

- **Local Ollama on the same host:** pick a local model that supports function
  tools; `config/research.ollama.example.json` uses `qwen3:8b` as an example.
  The named adapter accepts loopback `/v1` endpoints and uses no operator key;
  it sends a fixed non-secret compatibility placeholder. Set `AVIATION_RESEARCH_CONFIG` to the absolute JSON
  profile path before starting the agent. The model call stays on the host;
  current aggregate source acquisition can still require internet. A container's
  loopback is its own namespace, not the host's Ollama instance.
- **Hosted DeepSeek:** use `config/research.deepseek.example.json` and set the
  server-only `AVIATION_DEEPSEEK_API_KEY` and `AVIATION_RESEARCH_CONFIG`. Verify
  model availability and billing before use. This sends the question and
  relevant tool results to the configured provider; no deployment enables it by default.

Named DeepSeek uses the official HTTPS origin. The independent `openai-compatible` provider still accepts a custom HTTPS or loopback HTTP endpoint. No provider is
silently selected as a fallback. Model/server versions differ in tool calling
and streaming support; a model that does not successfully obtain evidence
cannot produce an accepted research answer.
