# Aviation Infrastructure Coverage

Audit and compare how civil aviation infrastructure is represented in the
[OurAirports open inventory](https://ourairports.com/data/). Pull a fresh edition
without an API key, report the country-level coverage behind a study, or compare
two archived editions without silently treating missing records as zero.

This tool measures the contents of a community-maintained inventory. It does not
measure passenger traffic, flight frequency, capacity, active airport status,
or aviation safety. The repository slug is historical: this is an infrastructure
coverage tool, not a whole value-chain model.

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
