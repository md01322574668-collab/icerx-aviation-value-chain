# Data contract

- Official source: [OurAirports downloads](https://ourairports.com/data/).
- Schema: [OurAirports data dictionary](https://ourairports.com/help/data-dictionary.html).
- OurAirports states that its data is released to the public domain and provides it
  without guarantees. We attribute the upstream project and do not redistribute
  its raw files in this repository.
- Dataset: nightly global `airports.csv`. The report records retrieval UTC, source URL,
  HTTP edition metadata when available, byte length and SHA-256. Retrieval time is
  not the date each record was verified.
- Units: counts of records in the selected edition; percentage points for changes
  in scheduled-service share. Denominator is all included non-closed sites.
- Selection: include only recognized non-closed types with a two-letter country
  code and nonempty unique identifier. First accepted occurrence of an identifier
  wins. Source-designated heliports, seaplane bases and balloonports remain
  distinguishable from airports by type; `closed_airport` is excluded.
- `scheduled_service=yes` is a source flag, not a traffic measure. Unknown flags
  are counted separately. A valid-format IATA code matches three uppercase
  letters; this does not certify an official code assignment.
- Method does not expose underlying site identifiers, locations, or rows.

## Offline terminal and provenance

`web/public/demo/coverage.json` is a handpicked 16-country slice generated from
one public OurAirports edition by `scripts/refresh_demo.py`. Selection is not a
world ranking or a representative statistical sample. The SHA-256 is the
fingerprint of the original input CSV, not of this JSON or a provider
signature. The demo has no raw airport records, station details or paid data.

`web/public/demo/value-chain.json` mirrors the data service's curated qualitative
taxonomy. Its sources are identified by node/edge in the JSON. Do not interpret
the diagram as a Sankey of measured costs, dollars or passenger flows. A return
to an earlier directory edition identifies changes in catalog coverage, not
independent proof of a change in actual operations.

## Separate annual carrier series

`GET /v1/annual/passengers` uses the [World Bank WDI Air transport, passengers
carried indicator (IS.AIR.PSGR)](https://data.worldbank.org/indicator/IS.AIR.PSGR).
It reports historical annual values for carriers associated with a reporting
economy, not passenger totals at the country's airports. Null years stay null,
and revisions or year coverage may differ by economy. It is not blended into
OurAirports coverage, or automatically substituted for a missing directory
result.

## Hypothetical economics and weather scope

The scenario calculator keeps operator assumptions separate from observations.
Its illustrative allocation uses deliberately hypothetical input shares, labelled
`observed: false`; it is **not** a global 2025 IATA ticket split, a carrier
income statement, or a forecast. Allocation, rounding and fuel sensitivity are
deterministic and bounds-checked. Negative modeled margin is kept as a number,
not plotted as a fictitious positive flow.

The provider status distinguishes unsupported operational weather from failed or
missing dataset requests. This terminal does not publish airport operating
conditions or fuse weather with real hub scenarios. NOAA METAR placeholders
are not bundled or used as a live fallback.

## NOAA historical climate context

`GET /v1/climate/monthly` is a narrow historical connector to [NOAA/NCEI Climate
at a Glance](https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series).
It returns contiguous U.S. regional monthly mean temperatures in °F for a
bounded range inside 1991–2024, with acquisition UTC, source SHA-256, and a
live-acquisition/cache/stale-cache label. “Live acquisition” describes the
fetch, not the historical measurements. With no valid cached acquisition,
an upstream timeout produces an explicit unavailable response. The fixed MCP
resource `icerx://climate/contiguous-us-mean-temperature` covers 2020–2024.
These are not airport observations, forecasts, closure evidence, flight rules,
or a causal input to the financial sensitivity model.
