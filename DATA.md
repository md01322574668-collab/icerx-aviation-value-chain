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
