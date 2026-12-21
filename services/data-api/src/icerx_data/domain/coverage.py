"""Pure country-level aggregation of OurAirports inventory snapshots."""
import csv
from collections import Counter, defaultdict
import io
import re
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Literal

from pydantic import BaseModel, Field

TYPES = frozenset({
    "balloonport", "heliport", "large_airport", "medium_airport",
    "seaplane_base", "small_airport",
})
CLOSED = {"closed_airport", "closed"}  # current source enum + old fixture compatibility
Sort = Literal["scheduled", "listed", "iata", "coverage"]
LIMIT = 25 * 1024 * 1024


class CountryCoverage(BaseModel):
    country: str
    listed_sites: int
    scheduled_sites: int
    iata_coded_sites: int
    scheduled_share_pct: float
    scheduled_status_missing: int
    invalid_iata_codes: int
    by_type: dict[str, int]


class Audit(BaseModel):
    total_rows: int = 0
    included: int = 0
    closed: int = 0
    invalid_country: int = 0
    invalid_identifier: int = 0
    unknown_type: int = 0
    duplicate_identifier: int = 0


class Provenance(BaseModel):
    url: str
    acquired_at: datetime
    last_modified: str | None = None
    etag: str | None = None
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    bytes: int = Field(gt=0, le=LIMIT)


class Snapshot(BaseModel):
    provenance: Provenance
    audit: Audit
    countries: list[CountryCoverage] = Field(min_length=1)


class CoverageReport(BaseModel):
    source: Provenance
    mode: Literal["live", "cache", "stale_cache", "offline_cache", "local_snapshot"]
    audit: Audit
    missing_countries: list[str] = Field(default_factory=list)
    countries: list[CountryCoverage]


def normalize_country(value: str) -> str:
    code = value.strip().upper()
    if not re.fullmatch("[A-Z]{2}", code):
        raise ValueError("Country must be an ISO-style two-letter code")
    return code


def parse(data: bytes) -> tuple[list[CountryCoverage], Audit]:
    if not data or len(data) > LIMIT:
        raise ValueError("CSV is empty or exceeds the 25 MiB limit")
    rows = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))
    requires = {"ident", "type", "iso_country", "scheduled_service", "iata_code"}
    if not requires.issubset(rows.fieldnames or []):
        raise ValueError("Missing required OurAirports CSV columns")
    seen = set()
    buckets = defaultdict(Counter)
    types = defaultdict(Counter)
    audit = Audit()
    for row in rows:
        audit.total_rows += 1
        code = row["iso_country"]
        if not code or not re.fullmatch("[A-Z]{2}", code.strip().upper()):
            audit.invalid_country += 1
            continue
        code = code.strip().upper()
        kind = (row["type"] or "").strip().lower()
        if kind in CLOSED:
            audit.closed += 1
            continue
        if kind not in TYPES:
            audit.unknown_type += 1
            continue
        ident = (row["ident"] or "").strip().upper()
        if not ident:
            audit.invalid_identifier += 1
            continue
        if ident in seen:
            audit.duplicate_identifier += 1
            continue
        seen.add(ident)
        audit.included += 1
        types[code][kind] += 1
        bucket = buckets[code]
        status = (row["scheduled_service"] or "").strip().lower()
        airport_code = (row["iata_code"] or "").strip().upper()
        bucket["listed"] += 1
        bucket["scheduled"] += status == "yes"
        bucket["scheduled_missing"] += status not in {"yes", "no"}
        if airport_code:
            bucket["iata"] += bool(re.fullmatch("[A-Z]{3}", airport_code))
            bucket["iata_invalid"] += not bool(re.fullmatch("[A-Z]{3}", airport_code))
    if not audit.included:
        raise ValueError("No usable non-closed airport rows")
    return [
        CountryCoverage(country=code, listed_sites=counts["listed"],
                        scheduled_sites=counts["scheduled"], iata_coded_sites=counts["iata"],
                        scheduled_share_pct=round(100 * counts["scheduled"] / counts["listed"], 2),
                        scheduled_status_missing=counts["scheduled_missing"],
                        invalid_iata_codes=counts["iata_invalid"],
                        by_type=dict(sorted(types[code].items())))
        for code, counts in sorted(buckets.items())
    ], audit


def select(rows: list[CountryCoverage], countries: list[str], sort: Sort, limit: int):
    query = sorted({normalize_country(code) for code in countries})
    attr = {"scheduled": "scheduled_sites", "listed": "listed_sites",
            "iata": "iata_coded_sites", "coverage": "scheduled_share_pct"}[sort]
    by_code = {row.country: row for row in rows}
    ranked = sorted((row for row in rows if not query or row.country in query),
                    key=lambda row: (-getattr(row, attr), row.country))
    return ranked[:limit], [code for code in query if code not in by_code]


def compare(before: Snapshot, after: Snapshot, countries: list[str]) -> list[dict]:
    left = {row.country: row for row in before.countries}
    right = {row.country: row for row in after.countries}
    codes = sorted({normalize_country(code) for code in countries} or left.keys() | right.keys())
    output = []
    for code in codes:
        old, new = left.get(code), right.get(code)
        if old and new:
            output.append({"country": code, "status": "comparable",
                           "listed_delta": new.listed_sites - old.listed_sites,
                           "scheduled_flag_delta": new.scheduled_sites - old.scheduled_sites,
                           "iata_coded_delta": new.iata_coded_sites - old.iata_coded_sites,
                           "scheduled_share_delta_pp": round(
                               new.scheduled_share_pct - old.scheduled_share_pct, 2)})
        else:
            output.append({"country": code, "status": "missing_before" if new else
                           "missing_after" if old else "missing_both", "listed_delta": None,
                           "scheduled_flag_delta": None, "iata_coded_delta": None,
                           "scheduled_share_delta_pp": None})
    return output


COVERAGE_COLUMNS = (
    "country", "listed_sites", "scheduled_sites", "scheduled_share_pct",
    "iata_coded_sites", "scheduled_status_missing", "invalid_iata_codes",
)
CHANGE_COLUMNS = (
    "country", "status", "listed_delta", "scheduled_flag_delta",
    "iata_coded_delta", "scheduled_share_delta_pp",
)


def _edition_columns(source: Provenance, prefix: str, mode: str) -> dict[str, str]:
    # Only emit date-shaped upstream metadata, never arbitrary header text in cells.
    modified = ""
    if source.last_modified:
        try:
            modified = parsedate_to_datetime(source.last_modified).isoformat()
        except (TypeError, ValueError, OverflowError):
            pass
    return {
        prefix + "mode": mode,
        prefix + "sha256": source.sha256,
        prefix + "acquired_at": source.acquired_at.isoformat(),
        prefix + "last_modified": modified,
    }


def _csv_table(columns, rows, provenance):
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=(*columns, *provenance),
                            extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({**row, **provenance})
    return buffer.getvalue()


def coverage_csv(report: CoverageReport, *, include_provenance: bool = False) -> str:
    metadata = (_edition_columns(report.source, "source_", report.mode)
                if include_provenance else {})
    return _csv_table(COVERAGE_COLUMNS, (row.model_dump() for row in report.countries), metadata)


def comparison_csv(changes: list[dict], before: Provenance, after: Provenance,
                   after_mode: str) -> str:
    metadata = {
        **_edition_columns(before, "before_", "local_snapshot"),
        **_edition_columns(after, "after_", after_mode),
    }
    return _csv_table(CHANGE_COLUMNS, changes, metadata)
