"""Regenerate the public, offline, country-level demo from the configured official source."""
import argparse
import json
from pathlib import Path

from icerx_data.domain.coverage import CoverageReport, select
from icerx_data.providers.ourairports import OurAirports

COUNTRIES = ["AU", "BR", "CA", "CN", "DE", "FR", "GB", "ID", "IN", "JP", "KE", "MX",
             "NG", "NZ", "SG", "US"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="replace the tracked aggregate artifact")
    parser.add_argument("--output", type=Path,
                        default=Path(__file__).resolve().parents[1] / "web/public/demo/coverage.json")
    args = parser.parse_args()
    edition = OurAirports().fetch()
    rows, missing = select(edition.countries, COUNTRIES, "listed", len(COUNTRIES))
    if missing or len(rows) != len(COUNTRIES):
        raise SystemExit("Source did not contain every intended country; no demo file changed.")
    report = CoverageReport(source=edition.provenance, audit=edition.audit, mode="offline_cache",
                            countries=rows, missing_countries=[])
    encoded = json.dumps(report.model_dump(mode="json"), ensure_ascii=False, indent=2) + "\n"
    if args.write:
        path = args.output.with_suffix(".json.tmp")
        try:
            path.write_text(encoded, encoding="utf-8")
            path.replace(args.output)
        finally:
            path.unlink(missing_ok=True)
    print(f"{'Wrote' if args.write else 'Validated'} {len(rows)} aggregate rows "
          f"from OurAirports edition {edition.provenance.sha256}")


if __name__ == "__main__":
    main()
