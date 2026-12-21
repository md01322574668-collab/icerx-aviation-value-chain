"""Command-line entry point for country-level aviation coverage research."""
import argparse
import json
import sys
from pathlib import Path

from icerx_data.domain.coverage import (CoverageReport, compare, comparison_csv, coverage_csv,
                            normalize_country, parse, select)
from icerx_data.providers.ourairports import SourceFailure, default_repository, from_file


def aggregate(data, country=None):
    """Legacy Python helper; use airport_domain.parse for the typed audit."""
    rows, _ = parse(data)
    rows, _ = select(rows, [country] if country else [], "scheduled", len(rows))
    if not rows:
        raise ValueError("No listed non-closed records matched that country/filter")
    return [row.model_dump(exclude={"scheduled_status_missing", "invalid_iata_codes"}) for row in rows]


def main(argv=None):
    p = argparse.ArgumentParser(description="Country-level OurAirports coverage; never traffic or operations")
    p.add_argument("--country", action="append", default=[], metavar="CC",
                   help="ISO-style two-letter country code; repeat to compare")
    p.add_argument("--sort", choices=["scheduled", "listed", "iata", "coverage"], default="scheduled")
    p.add_argument("--limit", type=int, default=20)
    source = p.add_mutually_exclusive_group()
    source.add_argument("--snapshot", type=Path, help="Use a specific local OurAirports-format CSV")
    source.add_argument("--offline", action="store_true", help="Use cache only; no request upstream")
    source.add_argument("--refresh", action="store_true", help="Attempt an immediate source refresh")
    p.add_argument("--compare-to", type=Path, help="Compare a baseline local CSV to --snapshot or current data")
    fmt = p.add_mutually_exclusive_group()
    fmt.add_argument("--json", action="store_true")
    fmt.add_argument("--csv", action="store_true", help="Write rows and source provenance as CSV")
    args = p.parse_args(argv)
    if not 1 <= args.limit <= 300:
        p.error("--limit must be between 1 and 300")
    try:
        codes = [normalize_country(code) for code in args.country]
        snapshot, mode = ((from_file(args.snapshot), "local_snapshot") if args.snapshot else
                          default_repository().get(offline=args.offline, refresh=args.refresh))
        if args.compare_to:
            before = from_file(args.compare_to)
            changes = compare(before, snapshot, codes)[:args.limit]
            if args.csv:
                print(comparison_csv(changes, before.provenance, snapshot.provenance, mode), end="")
                return
            if not args.json:
                print("Snapshot churn only, not airport openings/closures or traffic changes.")
            print(json.dumps({"before": before.provenance.model_dump(mode="json"),
                              "after": snapshot.provenance.model_dump(mode="json"),
                              "after_mode": mode, "changes": changes}, indent=2))
        else:
            rows, missing = select(snapshot.countries, codes, args.sort, args.limit)
            if codes and not rows:
                raise ValueError("No listed non-closed records matched that country/filter")
            report = CoverageReport(source=snapshot.provenance, mode=mode, audit=snapshot.audit,
                                    countries=rows, missing_countries=missing)
            if args.csv:
                print(coverage_csv(report, include_provenance=True), end="")
                if missing:
                    print("Not in snapshot: " + ", ".join(missing), file=sys.stderr)
            elif args.json:
                print(report.model_dump_json(indent=2))
            else:
                print(f"OurAirports: {mode}; acquired UTC {report.source.acquired_at.isoformat()}; "
                      f"{report.audit.included:,} usable rows")
                for row in rows:
                    print(f"{row.country}  {row.listed_sites:6d} listed  {row.scheduled_sites:6d} flagged "
                          f"scheduled ({row.scheduled_share_pct:5.1f}%)  {row.iata_coded_sites:6d} IATA-coded")
                if missing:
                    print("Not in snapshot: " + ", ".join(missing))
    except (OSError, ValueError, SourceFailure) as exc:
        p.exit(2, f"Coverage analysis failed: {exc}\n")


if __name__ == "__main__":
    main()
