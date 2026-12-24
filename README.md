# ICERX Aviation Value Chain

**Civil aviation data and value-chain research, with every result traceable to its source. 民航数据与航空产业链研究，分析结果可追溯至来源。**

[![Verify](https://github.com/md01322574668-collab/icerx-aviation-value-chain/actions/workflows/ci.yml/badge.svg)](https://github.com/md01322574668-collab/icerx-aviation-value-chain/actions/workflows/ci.yml)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)
[简体中文](docs/README.zh-CN.md) · [Open demo · no key](https://md01322574668-collab.github.io/icerx-aviation-value-chain/) · [Reviewer checklist](docs/reviewer-checklist.md) · [Data & methodology](DATA.md) · [Model setup](docs/research-console.md#model-configuration) · [Maintainer roadmap](docs/maintainer-roadmap.md) · [Release readiness](docs/release-readiness.md)

![15-second real no-key walkthrough: Canada and Australia coverage, hypothetical cost chart, frozen report and its source](docs/assets/demo-v1.gif)

Explore a frozen edition of national civil aviation inventory, browse a qualitative
industry value chain, or run evidence-backed questions with your own model. The
tool never treats catalogued sites or scheduled-service flags as passenger traffic,
actual flights, airport capacity, live operating status or safety measures.

[Open a still screenshot](docs/assets/coverage-v3.png)

[See the labelled hypothetical Sankey screenshot](docs/assets/illustrative-sankey-v3.png).
The 15-second recording shows actual browser interactions in no-key mode, not live model output.

## Try the no-key terminal

Requires Node.js 24/npm and a shell. No API key, model, or Python service needed.
The first build downloads npm dependencies. The built demo data are local.

```sh
git clone https://github.com/md01322574668-collab/icerx-aviation-value-chain.git
cd icerx-aviation-value-chain
./scripts/demo.sh
# Open http://127.0.0.1:4173
```

On Windows or without Bash, run `npm --prefix web ci`,
`npm --prefix web run build`, and `npm --prefix web run preview`.
The 16-country edition is a **real, frozen aggregate dataset**; no model processes
your question in demo mode. The industry dependency graph is **qualitative and
unweighted**, not an estimate of payment flows or ticket margins. Numerical scenario illustrations are opt-in and labelled as assumptions, not observed segment economics.
Open the historical context panels for 60 NOAA monthly U.S. mean temperatures
and 24 BTS monthly U.S. scheduled passenger-boarding counts. They are loaded
only when opened and require no live data request.

## Modes and architecture

| Mode | What it uses | What it cannot tell you |
| --- | --- | --- |
| Offline demo | Public, bundled national aggregates and source notes | Fresh conditions or free-form model answers |
| Live console | Your model + Pi Agent skills + typed country aggregate API | Airport-level or live operational details |
| Local MCP | The same read-only aggregate research tools over stdio | Arbitrary network access, code execution or model chat |
| Archive / CLI | Explicitly retained editions or operator-supplied archived CSVs | Traffic trends or comparisons without matching data |

```mermaid
flowchart LR
  Browser -->|"static edition / graph"| Demo[Bundled public data]
  Browser -->|"SSE progress + final evidence"| Agent[Pi Agent + skills]
  Agent -->|"allowlisted reads"| Data[FastAPI aggregates]
  MCP[Local MCP client] -->|"stdio: aggregate tools"| Data
  Data -->|bounded cache| Source[OurAirports public inventory]
  Data -->|optional| Archive[SQLite edition archive]
```

The Python data service lives in `services/data-api/`; the root install and CLI remain supported. Legacy root imports still work with a deprecation warning and are scheduled for removal in Python package 2.0; migrate to `icerx_data`. `agent/` and `web/` are independent
Node packages. `deploy/` contains the reverse proxy and optional Compose setup.

### Run locally

Requires Python 3.11+, Node.js 22.19+ (Node 24 recommended) and npm.
Run the following on your own machine, in three terminals. Start from the
repository root.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install .
uvicorn icerx_data.api.app:app --host 127.0.0.1 --port 8000
```

```sh
cp agent/config/research.example.json agent/config/research.local.json
cp .env.example .env
# Edit research.local.json to select a model; set the matching key in .env.
cd agent
npm ci
npm start
```

```sh
cd web
npm ci
npm run dev
```

Open the local address printed by Vite. The model in the template is an
example, not a default or a bundled subscription. Use a model with tool
calling for research. Without model credentials/configuration, chat reports
unavailable; the existing data API and CLI still work.

### Model and writing style

Keep model choices in `agent/config/research.local.json` and keys in the ignored
root `.env` or a server secret manager. Pick a named model for `agents.research`
and select `concise`, `analyst`, or `briefing`. One model is enough: the
research agent does both tool use and drafting. A second Pi Agent can review
the draft if you configure `agents.review` to reuse that model or select another
profile. It cannot alter the draft or call tools. See
[configuration and examples](docs/research-console.md#model-configuration).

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

## MCP and commercial scenarios

The standalone [MCP tarball](agent/mcp/README.md) works without cloning the
repository on the client machine once a trusted local tarball is available.
It uses Node, not Python or a model, in offline mode. Build it from this
checkout with `node agent/mcp/pack.mjs /absolute/destination`, then use the
following configuration in a stdio client (for example Cursor or Claude Desktop):

```json
{
  "mcpServers": {
    "icerx-aviation": {
      "command": "npx",
      "args": ["--yes", "--package=/absolute/destination/icerx-aviation-mcp-2.1.0.tgz", "aviation-mcp", "--offline"]
    }
  }
}
```

No npm registry publication is implied. Initial dependency installation may
need npm network access; the installed offline process does not. The local
artifact contains public OurAirports aggregates and a fixed NOAA series, not
private archives. For a connected data service, omit `--offline`.


Install the Node dependencies and run the data API. Add this entry to a local
MCP client's stdio configuration (replace the absolute checkout path):

```json
{
  "mcpServers": {
    "icerx-aviation": {
      "command": "node",
      "args": ["/absolute/path/icerx-aviation-value-chain/agent/src/mcp-server.mjs"],
      "env": {"AVIATION_DATA_BASE_URL": "http://127.0.0.1:8000"}
    }
  }
}
```

The MCP process does not require a model key. The resources list includes
`icerx://snapshots/latest` (local index metadata) and an attributed NOAA historical
regional context series. Compare Canada and Australia
within one inventory edition, check snapshot provenance, or assess a fuel-cost
change using explicitly supplied revenue and cost shares. The scenario residual
is not a carrier's reported profit. See the
[actual tool contracts](agent/README.md) and
[review acceptance checks](docs/reviewer-checklist.md).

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
uvicorn icerx_data.api.app:app --host 127.0.0.1 --port 8000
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

In a self-hosted console, open **Provenance → Compare archived editions**.
Configure `ICERX_AVIATION_ARCHIVE` on the data service (Compose uses a local
named volume), then let it capture two distinct live source editions.
The comparison verifies both stored editions, reports percentage-point versus
relative changes distinctly, and exports Markdown or JSON. Zero baselines and
missing values are explicit. The static site has one edition and never fetches
a backend or fabricates history. Economics and qualitative value-chain diagrams
are not measured historical snapshots.

You can separately archive your own CSV editions for CLI comparison. This repo
does not include those raw files. Preserve the source date for each download.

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

## License

Project-owned source and documentation distributed from this branch are
licensed under [MIT + No Claude (MITNC-1.0)](LICENSE)
(`LicenseRef-MITNC-1.0`), effective 2026-12-22. The
[official upstream text](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE) is used unchanged except
for the existing copyright holder. This is a **source-available** license,
not an OSI-approved open-source license.

Previously distributed MIT-licensed versions retain their original terms and
rights; this change does not revoke those grants or alter old tags or release
artifacts. Third-party code, dependency notices, external data and their
applicable licenses or terms remain unchanged. See [DATA.md](DATA.md).
Independent users' choice of tools is governed by Section 2(c) of the
license; this is not a blanket prohibition on independent tool use.
