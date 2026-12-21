# v1.1 review implementation notes

This describes the changes on the development branch, not a new public tag or
registry publication. The published v1.0.0 tag and images are unchanged.

| Review item | Implemented and checked |
| --- | --- |
| R-01 Chromium in CI | The existing Verify terminal job runs `npm --prefix web test`, which invokes the browser tests and builds the tested site. Added both offline context coverage and a self-hosted archive UI test without running the suite twice. |
| R-02 Offline climate | Real NOAA/NCEI national monthly values for the contiguous U.S., 2020–24; exact edition fingerprint. No airport-risk model or synthetic fallback. |
| R-03 Standalone MCP | A packable npm-format local tarball; tested stdio from an installation outside the checkout. Not published to npm. Without a service, only the verified bundled OurAirports and NOAA data are available. |
| R-04 Archive comparison | Stored pairs checked on read, absolute and relative deltas, null and zero-baseline semantics, browser comparison, Markdown and JSON. Live archive inputs are needed to see real edition changes. No fabricated demo history. |
| R-05 Additional demand data | Official monthly BTS public national series, not live positions. OpenSky requires written permission for live product integration, and a hub's class is not a flight count. No estimated fallback. |
| R-06 Documentation | Bilingual examples, real recording, four skill descriptions and explicit display/data/distribution boundaries. |
| Legacy Python entry points | Remain compatible in this iteration; the Python package 2.0 removal plan is documented in both READMEs. |

Verification reference for the earlier release: [Verify #13](https://github.com/md01322574668-collab/icerx-aviation-value-chain/actions/runs/50771290175).
See [data contracts](../DATA.md) for the methodology and source restrictions.
