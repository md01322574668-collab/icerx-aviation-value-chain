# Contributing

Keep the default path reproducible against public, documented data. Do not commit
downloaded CSVs, account credentials, local caches, private records, or fixtures
that look like live outputs. For upstream discrepancies, include the source URL
and edition metadata, expected behavior, and a small synthetic CSV reproducer.

```sh
python -m pip install -e '.[test]'
python -m pytest
aviation-value-chain --country AU --country CA --refresh --json
```

`airport_domain` is pure parsing, validation and aggregation. `airport_provider`
retrieves and fingerprints the public dataset or a local copy and maintains an
atomic cache. `airport_api` produces JSON and CSV; `aviation_value_chain` exposes
the CLI. Extend the fixture suite for parser or cache changes; verify that absent
data is never presented as observed zero. Keep the response contract
backward-compatible within `/v1` or propose a new major API version.
