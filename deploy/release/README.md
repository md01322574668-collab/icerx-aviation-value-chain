# Tagged project releases

[GitHub Actions](../../.github/workflows/release.yml) builds the Web, Data and
Agent images and publishes a GitHub Release after all pushes succeed. It
publishes only exact version tags. The project release number is independent
of the Python distribution version.

See the [maintainer checklist](../../docs/release-readiness.md) for the Verify
gate, first-publication permissions and anonymous pull checks.
