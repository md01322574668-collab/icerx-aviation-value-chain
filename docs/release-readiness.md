# First project release: readiness notes

This is the maintainer checklist for tagged project releases. Check the
GitHub Release and GHCR package pages for actual publication status.

## Release content

- Static, model-free Pages demo and 15-second real recording: public country inventory, verified edition
  fingerprint, qualitative relationships and a separately labelled illustrative
  cost example. Do not market it as a live model or operational weather feed.
- Service builds: `data`, `agent` and `web`. Their current Dockerfiles are
  checked by Verify; the Pages build alone does not run the two backend
  services.
- Native model and MCP local use are optional; model credentials stay on the
  operator's machine. The latest source metadata is not a provider signature
  or guarantee of availability.
- The repository-wide release number is independent of component package
  versions. A future repository `v1.0.0` does not downgrade the Python
  package or reset its compatibility lifecycle.

## Before publishing

1. Verify the exact reviewed commit: Python tests and wheel, Node/MCP tests,
   browser smoke, Compose health, and static Pages under its project path.
2. Review the [acceptance cases](reviewer-checklist.md) and [data limits](../DATA.md).
   Review the intended GHCR package names, organization visibility/billing,
   and permissions. Release only the intended public repository's exact tag;
   do not publish a floating `latest` or silently change package visibility.
3. The [tagged-release workflow](../.github/workflows/release.yml) must
   be present at the exact release commit before creating a tag.
   It grants package write only to the image job and release-write only to
   the release job, and uses the Actions-provided token rather than a personal
   credential. Verify published digests, release notes and visibility after an
   authorized first release. GHCR packages start private: explicitly set the
   three intended package visibilities to public and independently inspect or
   pull each exact version without account credentials.
4. Community announcements should link the verified demo and actual results.
   Do not promise Trending placement, imply IATA endorsement, or claim data
   sources that are not in the code. Prepare posts for owner review before
   contacting outside communities.
