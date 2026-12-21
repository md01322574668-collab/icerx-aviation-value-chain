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


The static site and standalone MCP package bundle the **60** national NOAA
points for 2020–2024 from the [fixed NOAA JSON query](https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series/110/tavg/1/0/2020-2024.json).
They are labelled `frozen_demo`; static Pages never contacts the data API.
Refresh with `python scripts/refresh_demo.py --dataset climate --write` after
installing the project. The artifact records the acquisition time and original
response fingerprint. The fingerprint is not a provider signature.

## BTS historical U.S. carrier demand

The separately labelled [BTS Monthly Transportation Statistics](https://data.bts.gov/Research-and-Statistics/Monthly-Transportation-Statistics/crem-w557)
panel is a frozen 24-month selection (2024–2025), in scheduled passenger boardings
on U.S. carriers, national level, not seasonally adjusted. BTS metadata labels
the dataset **Public Domain U.S. Government**. All three published categories
are kept independently. They may differ slightly from their arithmetic sum
because the source rounds them. Boarding counts are not unique people,
airport-level traffic, positions, delays or congestion, and are not combined
with the climate panel to infer operational risk. No OpenSky data is bundled.
[OpenSky's terms](https://opensky-network.org/about/terms-of-use) require
permission for integration into a live product and restrict redistribution.

## Compared archive editions

`GET /v1/snapshots?limit=15` lists verified OurAirports editions without
fetching an upstream replacement. Compare a chronologically ordered pair with
`GET /v1/snapshots/diff?before=…&after=…&domain=coverage&country=CA`.
Both the frozen payload integrity and source metadata are checked. The
`changes` field is retained for existing clients; `diffs` adds numeric
before/after, signed absolute and relative deltas, direction, unit, and
`relative_status`. A zero baseline has no relative percentage. Absent data
stays null. Relative comparison is on stored country inventory counts or
shares, not observed service performance or economics.
