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

## Adding an aviation research skill

Start with one narrowly scoped, publicly defined measure. Add a `SKILL.md` to a
reviewed skill directory and state who publishes the data, which level is
measured, what the denominator is, and what the result cannot support.
The runtime loads approved skill paths only. Adding a file does not grant
execution privileges or create a tool.

For a new read-only tool, provide a strict input schema, a bounded response,
and edition/time/source metadata. Do not take arbitrary URLs or paths. Add
tests for missing data, invalid country codes, tool errors, and source-edition
mismatch. If a tool is shared over MCP, preserve its read-only contract there
as well. Validate the CLI, API, or browser entry point relevant to the change.

To revise the offline bundle, run `python scripts/refresh_demo.py --write` for
the actual coverage snapshot or
`python scripts/export_public_contracts.py --write-graph` for the curated
taxonomy. Review diffs and record source/dataset changes. Never substitute
fabricated counts or change the mode to imply that bundled data are live.

### Browser acceptance

`npm --prefix web test` includes contract checks and a real Chromium smoke
test against the built static site under a project subpath. It requires
Chrome at the standard GitHub Ubuntu runner path, or an explicit local
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` absolute path to Chrome/Chromium. On Windows
set that environment variable from PowerShell before running the test. The
browser is not downloaded by the test; a missing installation fails instead
of silently skipping the check. The test starts a loopback-only server,
checks layout and evidence interaction, and asserts that no live-model
requests leave the static demo.

## Contribution licensing
By submitting new contributions for inclusion, you license only material
you have the right to license under the project's [MITNC-1.0](LICENSE)
terms. Disclose third-party material and keep its required notices; do not
relicense upstream code or data without rights holder authorization.
This applies to new submissions, not previous contributions retroactively.
