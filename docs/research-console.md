# Aviation research console: operation and verification

## Contract and trust boundary

Browser → same-origin POST /api/chat → Pi Agent → aggregate data API.
GET /api/health reports service liveness and whether an Agent model is
configured; it does not contact a provider or promise upstream availability.

POST accepts exactly a JSON object with a question string (up to 1000
characters). A successful result includes answer, mode (agent), and an evidence
array. The first model turn must select a tool on supported provider adapters; compatible endpoints must implement tool calling. Evidence carries the source URL and, when available, acquisition
time, edition fingerprint and cache mode. Source URLs are derived from trusted
tools, not from user input or LLM-generated links. Errors have
{"error":{"code":"...","message":"..."}}. No raw provider errors or keys are
sent to the browser. No user-supplied URLs, arbitrary shell/exec tools,
file browsing, or live flight information are exposed.

Separate the immutable skills (trusted local SKILL.md files) from untrusted
questions and upstream data. Skill files specify when to use tools and how
to qualify claims; they are not executable extensions and must not be loaded
from arbitrary paths. Keep quantitative answers attached to actual tool
observations. Explicit questions about inferring traffic from the inventory use the methodology tool directly. Methodology-only and history-availability-only replies use the verified scope rules rather than model-written claims about what those tools measure. Do not treat missing countries as zero or compare different
snapshots as though they were the same edition.

## Model configuration

Copy `agent/config/research.example.json` to `agent/config/research.local.json`.
Copy `.env.example` to `.env` at the repository root. Edit the JSON on the server,
then restart the Node agent. The checked-in example has no credentials. The
ignored local JSON and `.env` should not be published; give the latter restrictive
file permissions (for example `chmod 600 .env` on Linux).

- `version`: use `1`.
- `style`: `concise` for a short direct answer, `analyst` (default) for findings
  and limitations, or `briefing` for an executive summary. These presets guide
  drafting, not scope, evidence, safety, or the fixed source-validity replies.
- `models`: named profiles, each with a `provider`, `model` and the **name** of
  an `apiKeyEnv` environment variable (e.g. `AVIATION_MODEL_API_KEY`). Providers:
  `openai`, `anthropic`, `google`, `openrouter`, `openai-compatible`. For
  `openai-compatible`, set `baseURL` to the operator's HTTPS endpoint or
  loopback HTTP endpoint including its API prefix (e.g.
  `http://127.0.0.1:8081/v1` on a native host). For a deliberately
  unauthenticated local model, the key can be a dummy value such as
  `local-only`. Native providers use the Pi model catalog; counts require
  a model and endpoint that implement tool calling.
- `agents.research`: required profile name. This Pi Agent collects evidence
  and drafts. The default setup does not need any other model.
- `agents.review`: optional profile name. Set it to the same model for a
  separate pass or to a different profile. The second Pi Agent gets only the
  question, draft and successful aggregate tool results. Its only control
  response is PASS or REJECT. It has no tools and cannot change the draft.
  If it rejects, returns anything other than PASS, fails, or runs out of
  time, no unreviewed draft is published. It is an advisory model check,
  not a proof of correctness. Fixed methodology replies do not call it.

Example with a separate review model (model IDs are examples):

```json
{
  "version": 1,
  "style": "briefing",
  "models": {
    "primary": {"provider": "openai", "model": "gpt-4o-mini", "apiKeyEnv": "AVIATION_MODEL_API_KEY"},
    "checker": {"provider": "openai", "model": "gpt-4.1-mini", "apiKeyEnv": "AVIATION_REVIEW_API_KEY"}
  },
  "agents": {"research": "primary", "review": "checker"}
}
```

Omit `review` unless the additional latency, quota and data sharing are acceptable.
If you pick a different provider, that provider also receives the question, draft
and aggregate results. There is no automatic model discovery or provider fallback,
and the browser cannot choose a model or send style instructions as configuration.
The review uses one of the request's five model calls and shares its time limit.

For native execution, exported variables win over the optional root `.env`.
If JSON is present, it selects the models and style. If no JSON is present,
the earlier `AVIATION_MODEL_PROVIDER`, `AVIATION_MODEL_ID`,
`AVIATION_MODEL_API_KEY` and `AVIATION_MODEL_BASE_URL` setup still works.
To select a different JSON file natively, set `AVIATION_RESEARCH_CONFIG` to
its absolute path. An explicitly selected missing/malformed file does not fall back.
`AVIATION_RESEARCH_TIMEOUT_MS` is 45,000 by default (range 1,000–85,000).

## Deployment

Native development instructions are in the root README. For an operator
with Docker Compose 2.24+ installed, prepare the same local JSON and root
`.env`, then run from the repo root. Compose mounts the config directory
read-only and only the agent receives root `.env` model keys. Container loopback
does not reach a local model running on the host; the native instructions
are simpler for that setup.

```sh
docker compose -f deploy/compose.yml up --build
```

Open http://127.0.0.1:8080. Compose publishes only that loopback port; data
and agent services are reached internally. The data cache is a named volume.
Do not remove that volume during ordinary restarts. For a public HTTPS
installation, use an authenticating reverse proxy, set AVIATION_PUBLIC_ORIGIN
to the exact HTTPS origin, and preserve the original Host header. Keep model
API keys on the agent side and set budget limits and rate limits. No automatic
public deployment is performed by this repository.

## Checks

```sh
python -m pip install -e '.[test]'
python -m pytest -q
(cd agent && npm ci && npm test)
(cd web && npm ci && npm run build)
curl -fsS http://127.0.0.1:8787/api/health
```

Use a configured tool-calling model and check both quantitative and explanatory
questions; confirm that the answer aligns with tool evidence. Test no-model
mode separately: the console should explain unavailability, not show a canned
model answer. Check that a live provider error is not exposed as a stack trace
and that slow requests time out. If the aggregate service can serve an allowed
last-good snapshot, label that cache mode; if no acceptable data are available,
do not invent counts.

## Troubleshooting

- model_not_configured: check the research profile and its key in the Node process, not Vite.
- upstream_unavailable: inspect provider access and the FastAPI health/coverage
  path separately; confirm the model supports tool calling.
- origin_not_allowed: use the configured local/HTTPS console origin and do not
  enable broad CORS as a workaround.
- Busy or timeout: check provider and upstream latency, avoid hammering the
  service, and keep concurrency bounded.

## Local MCP

Start the data service first. In an MCP client that supports local stdio
servers, use `node` as the command and the absolute path to the repository's
`agent/src/mcp-server.mjs` as its argument after `npm --prefix agent ci`.
For interactive package usage, `npm --prefix agent run mcp` provides the same
server; programmatic clients should use direct Node so npm banners cannot
interfere with standard output. Provide `AVIATION_DATA_BASE_URL` in the
MCP process environment when not using the default loopback data service.
Do not configure a model key for this server. Its tools are bounded, read only,
and expose no arbitrary URLs, commands or local files.

## Observable research progress

For a streaming client, send the same question JSON to `POST /api/chat/stream`.
Server-sent events carry `stage` for observable status, followed by a single
`result` or `error`. Errors before a stream is established use the usual JSON
HTTP error contract. Stages are operational events, not chain-of-thought.
A broken stream or non-verified answer must not silently become a demo result.
The non-streaming `POST /api/chat` remains compatible.

## Dataset snapshots and qualitative value chain

The data layer provides a qualitative, sourced seven-stage value-chain map and
an operator-controlled SQLite archive of public national aggregates. Compose
stores both the bounded last-known-good cache and archive in its named volume.
Use the data service's OpenAPI docs (`/docs` on the data service) for the actual
schemas, archive enablement and endpoint parameters. Archive IDs fingerprint
source editions, not signatures, and the API never equates catalog changes
with installed capacity or realized traffic.

For SDK/model tooling, run `python scripts/export_public_contracts.py --openapi /tmp/icerx-openapi.json`
after installing the data package. Feed that runtime schema to your OpenAPI
client generator. For Ollama or another OpenAI-compatible local runtime, use
the tool-capable model ID advertised by that runtime, `openai-compatible`,
and its loopback `/v1` endpoint (typically `http://127.0.0.1:11434/v1` for
native Ollama). A dormant model or a model without tool calls is not a fallback.

### Demo and release deployment

The static-only GitHub Pages workflow is manually dispatched on `main` after enabling Pages with GitHub Actions as its source. It publishes built HTML/CSS/JS and the
tracked public snapshot only. It never publishes model config, a cache volume,
the Node agent, API keys or a public model-backed endpoint. Keep BYOK
deployments private unless you have added operator authentication and spending
limits. If the optional release workflow has been approved and installed, an exact `vX.Y.Z` tag triggers image builds; validate CI on the commit
before tagging. The three service images are separate and are tagged by
release version, not overwritten under `latest`.

## Evidence streaming v3

The compatible `POST /api/chat` and `POST /api/chat/stream` endpoints are still
available. `POST /api/research/stream` adds an explicit live/replay selection.
The v3 wire contract emits status, source snapshots or references, report
deltas, and a terminal result. For live questions, report text is buffered
until tool evidence and any configured review have passed. Streamed text
represents an approved report, not speculative tokens or internal reasoning.
Replay must be requested explicitly and uses the same checked-in national
data as the public static site. A configuration or provider failure never
switches to replay by itself.

Operator-supplied scenario assumptions are independently validated and kept
separate from measured data. The economics and sensitivity tools do not scrape a
real route or infer an airline's actual costs. For the request shape and model
configuration examples, see [Agent operation](../agent/README.md).

The local MCP server exposes two additional deterministic commercial
calculators using explicit operator assumptions, and fixed resources for
latest local snapshot metadata and NOAA historical regional climate context.
A disabled or empty archive is not evidence that no external edition exists.
See [the precise request schemas](../agent/README.md#read-only-mcp).
