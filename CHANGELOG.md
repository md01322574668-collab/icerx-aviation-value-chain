# Changelog

## 2.1.0

- Add server-only named model profiles and configurable answer styles.
- Optionally use a separate Pi Agent to audit evidence without tools or rewriting.
- Keep credentials outside model profiles and preserve legacy single-model environment settings.

## 2.0.0 (research console)

- Add a standalone Pi research Agent and typed read-only skills, with a
  separately built browser frontend and source evidence.
- Keep the existing Python country-coverage API, CLI and data semantics.
- Add an optional loopback-only deployment and operational verification guide.

## 1.1.0

- Export coverage or two snapshot editions as CSV with source fingerprints and timestamps.
- Verify installed wheels on Linux and Windows, and run live-source smoke checks
  separately from normal push and PR checks.

## 1.0.0

- Initial public release of the CLI and API.
