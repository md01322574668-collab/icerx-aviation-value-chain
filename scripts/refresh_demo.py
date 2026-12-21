"""Regenerate the public, offline, country-level demo from the configured official source."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

from icerx_data.domain.coverage import CoverageReport, select
from icerx_data.providers.ourairports import OurAirports
from icerx_data.providers.noaa_climate import DEMO_SOURCE_URL, ClimateSeries, _parse, _read_source

COUNTRIES = ["AU", "BR", "CA", "CN", "DE", "FR", "GB", "ID", "IN", "JP", "KE", "MX",
             "NG", "NZ", "SG", "US"]


def coverage_artifact():
    edition = OurAirports().fetch()
    rows, missing = select(edition.countries, COUNTRIES, "listed", len(COUNTRIES))
    if missing or len(rows) != len(COUNTRIES):
        raise SystemExit("Source did not contain every intended country; no demo file changed.")
    report = CoverageReport(source=edition.provenance, audit=edition.audit, mode="offline_cache",
                            countries=rows, missing_countries=[])
    return report.model_dump(mode="json"), len(rows), edition.provenance.sha256


def climate_artifact():
    raw = _read_source(DEMO_SOURCE_URL)
    report = ClimateSeries(source_url=DEMO_SOURCE_URL, acquired_at=datetime.now(timezone.utc),
                           sha256=hashlib.sha256(raw).hexdigest(), mode="live", start_year=2020,
                           end_year=2024, series=list(_parse(raw, start_year=2020)))
    return {**report.model_dump(mode="json"), "mode": "frozen_demo"}, len(report.series), report.sha256


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", choices=("coverage", "climate"), default="coverage")
    parser.add_argument("--write", action="store_true", help="replace the tracked aggregate artifact")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    output = args.output or (Path(__file__).resolve().parents[1] / "web/public/demo" /
                             f"{args.dataset}.json")
    doc, count, source_hash = (climate_artifact() if args.dataset == "climate" else coverage_artifact())
    if args.write:
        path = output.with_suffix(".json.tmp")
        try:
            path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            path.replace(output)
        finally:
            path.unlink(missing_ok=True)
    print(f"{'Wrote' if args.write else 'Validated'} {count} {args.dataset} rows from {source_hash}")


if __name__ == "__main__":
    main()
