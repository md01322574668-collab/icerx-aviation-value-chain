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

## Deployment

Native development instructions are in the root README. For an operator
with Docker Compose installed, supply model settings as environment variables
or in a locally protected, ignored environment file, then run from the repo root:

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

- model_not_configured: check the Node process variables, not the Vite process.
- upstream_unavailable: inspect provider access and the FastAPI health/coverage
  path separately; confirm the model supports tool calling.
- origin_not_allowed: use the configured local/HTTPS console origin and do not
  enable broad CORS as a workaround.
- Busy or timeout: check provider and upstream latency, avoid hammering the
  service, and keep concurrency bounded.
