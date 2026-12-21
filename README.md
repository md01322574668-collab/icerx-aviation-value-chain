# Aviation Infrastructure Coverage

Audit and compare how civil aviation infrastructure is represented in the
[OurAirports open inventory](https://ourairports.com/data/). Pull a fresh edition
without an API key, report the country-level coverage behind a study, or compare
two archived editions without silently treating missing records as zero.

This tool measures the contents of a community-maintained inventory. It does not
measure passenger traffic, flight frequency, capacity, active airport status,
or aviation safety. The repository slug is historical: this is an infrastructure
coverage tool, not a whole value-chain model.

## Research console

Ask about country-level inventory coverage, compare countries within the same
source edition, or ask what the indicators mean. The browser submits only the
question to a separate Node service. The official Pi Agent runs server-side,
chooses from a bounded set of read-only research tools, and returns an answer
with a separate evidence list. Metrics remain in the existing FastAPI service;
the UI and model do not read raw airport records.

| Component | Role |
| --- | --- |
| web/ | TypeScript browser client; static build, no model credentials |
| agent/ | Node.js, Pi Agent runtime, local SKILL.md instructions and typed read-only tools |
| airport_api.py | Existing FastAPI JSON/CSV data service; still independently usable |
| deploy/ | Optional loopback-only Compose deployment with a reverse proxy |

### Run locally

Requires Python 3.11+, Node.js 22.19+ (Node 24 recommended) and npm.
Run the following on your own machine, in three terminals. Start from the
repository root.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install .
uvicorn airport_api:app --host 127.0.0.1 --port 8000
```

```sh
cd agent
npm ci
# Set the model provider and ID; provide any API key securely in this process.
export AVIATION_MODEL_PROVIDER=openai
export AVIATION_MODEL_ID=gpt-4o-mini
npm start
```

```sh
cd web
npm ci
npm run dev
```

Open the local address printed by Vite. The OpenAI model ID above is an
example, not a default or a bundled subscription; select a model available
to you that supports tool calling. Without model credentials/configuration
the health endpoint marks chat unavailable and returns a configuration
error for questions; the existing data API and CLI still work. No example
key is provided. Do not put a real key in the browser, Git, or a document.

### Model settings

| Server variable | Meaning |
| --- | --- |
| AVIATION_MODEL_PROVIDER | openai, anthropic, google, openrouter, or openai-compatible |
| AVIATION_MODEL_ID | A tool-capable model supported by that provider |
| AVIATION_MODEL_API_KEY | Server-side key; for a deliberately unauthenticated loopback runtime only, set a non-secret placeholder such as local-only |
| AVIATION_MODEL_BASE_URL | Explicit administrator-controlled base URL for openai-compatible; HTTPS or loopback HTTP |
| AVIATION_DATA_BASE_URL | Internal aggregate FastAPI origin; defaults to http://127.0.0.1:8000 |
| AVIATION_PUBLIC_ORIGIN | Exact browser origin if reverse proxy uses a non-loopback hostname |
| AVIATION_RESEARCH_TIMEOUT_MS | Default 45000; 1000–85000 for more time on local models |

The console is single-turn; no conversation history or raw prompt is stored
by the application. A configured remote model service will receive the
question and the aggregate evidence retrieved for it, under that service's
terms. For public deployment put authentication, request limits and a provider
spending cap in front of the agent. Do not expose an operator-funded chat
endpoint as an unrestricted public API. The provided Compose binding is local
only; see [operation and verification](docs/research-console.md).

Try **“Compare the scheduled-service flags in Canada and Australia from the
same source edition”**, or **“What does a valid-format IATA code mean here?”**
The data measure what's listed in a particular inventory, not aircraft
movements, airline schedules, passenger volumes, capacity, or risk. For a
versioned comparison of two offline CSV snapshots, continue using the CLI;
chat does not accept URLs or upload snapshots.

## Installation

Python 3.11+.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install .
aviation-value-chain --country AU --country CA --sort listed --json
```

Cross-check a spreadsheet export or map denominator before publishing a regional
study. For each country, the result includes non-closed listed sites, sites flagged
as having scheduled service, records bearing a valid-format IATA code, source
types, and missing or malformed values. An audit counts exclusions across the
entire source (not only returned countries). Its SHA-256 provenance fingerprints
the input edition; it is not a signature or proof of authorship.

## Serve the API or save a spreadsheet

```sh
uvicorn airport_api:app --host 127.0.0.1 --port 8000
```

```sh
curl 'http://127.0.0.1:8000/v1/countries?country=AU&country=CA&sort=listed'
curl 'http://127.0.0.1:8000/v1/countries.csv?country=AU&country=CA' -o aviation-coverage.csv
```

For an export that does not require a running server:

```sh
aviation-value-chain --country AU --country CA --csv > aviation-coverage.csv
```

Standalone CLI CSV appends provenance columns (cache mode, input SHA-256,
acquisition time and the HTTP edition timestamp when available). Missing
requested countries are reported on stderr rather than inserted as zero rows.
Use `--json` for the full source metadata, audit and per-type breakdown.

Swagger UI: <http://127.0.0.1:8000/docs>. Exports are country-level only.
An absent country is listed in `missing_countries` in JSON, not returned with
zero counts. CSV includes source fingerprint, retrieval time, and cache mode in
HTTP headers. Requests can return 503 if the upstream source and acceptable
cache are unavailable. Deploy behind your own rate limits and authentication
if you expose the service beyond localhost.

## Reproduce a snapshot comparison

Archive the CSV editions independently; this repo does not include large data
files. Preserve the source date alongside each download.

```sh
aviation-value-chain --compare-to archive/previous.csv --snapshot archive/current.csv \
  --country AU --country CA --json
```

Deltas measure **inventory changes**, not airport construction, closures, or
traffic. Changes in coverage can come from edits, renamed records, or new
contributors. An omitted country yields a missing status and null deltas. Replace
`--json` with `--csv` for a spreadsheet-ready comparison with both source
fingerprints. Missing deltas appear as blank fields, distinct from zero.

## Source and cache

The first run requests the public OurAirports airport CSV. The cache stores
normalized aggregate data for six hours, then attempts a fresh download.
If upstream fails, cached data up to seven days old is usable and marked
`stale_cache`. With `--offline` or API `offline=true`, only the cache is used,
regardless of age, and the result is marked `offline_cache`. Use `--refresh` to
attempt an immediate source refresh, still with the same stale-cache safeguards.
Set `ICERX_AVIATION_CACHE` to override the default cache file. Local snapshots
are treated as unauthenticated and never replace the online cache. See [DATA.md](DATA.md).

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md) for architecture, tests, and input policy.
Maintainer and author: Charlotte Taylor.
