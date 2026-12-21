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

## Release checklist

- Run the offline suite before opening a PR. CI tests the declared Python
  versions on Linux plus Python 3.12 on Windows.
- Build the source distribution and wheel with `python -m build`.
  Install the wheel in a clean environment and run `aviation-value-chain --help`
  outside the checkout. CI checks this on Linux and Windows.
- When source handling changes, use the manual **Verify** workflow to check
  the live public source. Do not make pull-request checks depend on that service.
- Update CHANGELOG.md for user-visible changes. Keep data units and CLI/API
  compatibility within the current major version.

## Research console

Run the Node agent tests and independent web build when editing the console:

```sh
(cd agent && npm ci && npm test)
(cd web && npm ci && npm run build)
```

Keep provider credentials server-side, run CI fixtures offline, and prefer
synthetic input in regression cases. New skills must have fixed reviewed
instructions and allowlisted, read-only aggregate tools. Never add unrestricted
network access or expose raw airport records through the model boundary.
