#!/usr/bin/env python3
"""Freeze the official U.S. BTS national, historical 2024–2025 passenger series."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


BASE = "https://data.bts.gov"
DATASET = "crem-w557"
TITLE = "Monthly Transportation Statistics"
LANDING_URL = f"{BASE}/Research-and-Statistics/Monthly-Transportation-Statistics/{DATASET}"
METADATA_URL = f"{BASE}/api/views/{DATASET}.json"
DEFINITION_URL = (
    "https://www.bts.gov/newsroom/december-2025-us-airline-traffic-data-down-26-same-month-last-year"
)
LICENSE = "Public Domain U.S. Government"
LICENSE_URL = "https://www.usa.gov/government-works"
EXPECTED_MONTHS = tuple(f"{year}-{month:02d}" for year in (2024, 2025) for month in range(1, 13))
MEASURES = {
    name: f"u_s_airline_traffic_{name}_non_seasonally_adjusted"
    for name in ("total", "domestic", "international")
}
FIELDS = ("date", *MEASURES.values())
QUERY = urlencode(
    {
        "$select": ",".join(FIELDS),
        "$where": "date >= '2024-01-01T00:00:00.000' AND date < '2026-01-01T00:00:00.000'",
        "$order": "date ASC",
        "$limit": str(len(EXPECTED_MONTHS)),
    }
)
QUERY_URL = f"{BASE}/resource/{DATASET}.json?{QUERY}"
QUERY_LIMIT = 60_000
METADATA_LIMIT = 1_500_000
DATE = re.compile(r"(?P<month>[0-9]{4}-[0-9]{2})-01T00:00:00(?:\.[0-9]{3})?")
INTEGER_COUNT = re.compile(r"[0-9]{1,10}(?:\.0{1,6})?")
DEFAULT = Path(__file__).resolve().parents[1] / "web/public/demo/bts-demand.json"


class SourceError(ValueError):
    """An unexpected source, schema, licensing label or domain value."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # The scripted data release is bound to the originally approved host.
        return None


def get(url: str, limit: int) -> tuple[bytes, str | None]:
    if url not in (QUERY_URL, METADATA_URL):
        raise SourceError("unexpected BTS source URL")
    request = Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "icerx-bts-historical-snapshot/1"},
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=20) as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise SourceError("BTS returned a non-JSON or unsuccessful response")
            result = response.read(limit + 1)
            modified = response.headers.get("Last-Modified")
    except HTTPError as exc:
        exc.close()
        raise SourceError(f"BTS request failed (HTTP {exc.code})") from None
    except OSError as exc:
        raise SourceError("BTS request unavailable; previous snapshot was not changed") from exc
    if not result or len(result) > limit:
        raise SourceError("BTS response was empty or exceeded its byte limit")
    return result, modified


def unique_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise SourceError("BTS JSON contains a duplicate key")
        result[key] = value
    return result


def decode(raw: bytes) -> object:
    try:
        return json.loads(raw, object_pairs_hook=unique_pairs, parse_float=Decimal)
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise SourceError("invalid BTS JSON") from exc


def validate_metadata(raw: bytes) -> str | None:
    value = decode(raw)
    if not isinstance(value, dict) or value.get("id") != DATASET or value.get("name") != TITLE:
        raise SourceError("unexpected BTS catalog dataset")
    license_data = value.get("license")
    if (
        value.get("licenseId") != "USGOV_WORKS"
        or not isinstance(license_data, dict)
        or license_data.get("name") != LICENSE
        or license_data.get("termsLink") != LICENSE_URL
    ):
        raise SourceError("BTS catalog license did not match the verified public-domain designation")
    columns = value.get("columns")
    if not isinstance(columns, list):
        raise SourceError("BTS catalog field schema missing")
    by_name = {row.get("fieldName"): row for row in columns if isinstance(row, dict)}
    for name, field in MEASURES.items():
        row = by_name.get(field, {})
        expected_label = f"U.S. Airline Traffic - {name.title()} - Non Seasonally Adjusted"
        if row.get("name") != expected_label or row.get("dataTypeName") != "number":
            raise SourceError(f"BTS catalog field definition changed: {field}")
    if "date" not in by_name:
        raise SourceError("BTS catalog date field missing")
    stamp = value.get("rowsUpdatedAt")
    return utc_text(datetime.fromtimestamp(stamp, tz=timezone.utc)) if type(stamp) is int else None


def positive_count(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, (str, int, Decimal)):
        raise SourceError("BTS count is not an integer passenger count")
    text = str(value)
    if not INTEGER_COUNT.fullmatch(text):
        raise SourceError("BTS count was missing, fractional or implausibly large")
    try:
        count = int(Decimal(text))
    except InvalidOperation as exc:
        raise SourceError("invalid BTS count") from exc
    if not 0 < count <= 250_000_000:
        raise SourceError("BTS monthly count outside the plausible positive range")
    return count


def normalize(raw: bytes) -> list[dict[str, str | int]]:
    value = decode(raw)
    if not isinstance(value, list) or len(value) != len(EXPECTED_MONTHS):
        raise SourceError("expected exactly 24 reported months")
    out: list[dict[str, str | int]] = []
    seen: set[str] = set()
    for raw_row in value:
        if not isinstance(raw_row, dict) or set(raw_row) != set(FIELDS):
            raise SourceError("BTS row has missing or unexpected fields")
        normalized_date = DATE.fullmatch(raw_row["date"]) if isinstance(raw_row["date"], str) else None
        if normalized_date is None:
            raise SourceError("invalid BTS reference month")
        month = normalized_date["month"]
        if month in seen or month not in EXPECTED_MONTHS:
            raise SourceError("BTS result has a duplicate or out-of-window month")
        seen.add(month)
        counts = {name: positive_count(raw_row[field]) for name, field in MEASURES.items()}
        total, domestic, international = (counts[name] for name in ("total", "domestic", "international"))
        if total < 1_000_000 or abs(total - domestic - international) > 2_000:
            raise SourceError("BTS reported national counts failed the consistency check")
        out.append({"month": month, **counts})
    if tuple(row["month"] for row in out) != EXPECTED_MONTHS:
        raise SourceError("published month sequence is incomplete or unordered")
    return out


def utc_text(date: datetime) -> str:
    return date.isoformat(timespec="seconds").replace("+00:00", "Z")


def snapshot() -> dict[str, object]:
    metadata, _ = get(METADATA_URL, METADATA_LIMIT)
    updated = validate_metadata(metadata)
    source, modified = get(QUERY_URL, QUERY_LIMIT)
    retrieved = utc_text(datetime.now(timezone.utc))
    rows = normalize(source)
    return {
        "schema_version": "1",
        "source": {
            "title": f"U.S. Bureau of Transportation Statistics | {TITLE}",
            "url": LANDING_URL,
            "query_url": QUERY_URL,
            "metadata_url": METADATA_URL,
            "definition_url": DEFINITION_URL,
            "license": LICENSE,
            "license_url": LICENSE_URL,
            "retrieved_at": retrieved,
            "sha256": hashlib.sha256(source).hexdigest(),
            "response_bytes": len(source),
            "upstream_last_modified": modified,
            "catalog_rows_updated_at": updated,
        },
        "scope": {
            "geography": "United States",
            "population": "U.S. carrier scheduled passenger enplanements",
            "frequency": "monthly",
            "seasonally_adjusted": False,
            "unit": "passenger enplanements",
            "notice": (
                "Historical national U.S.-carrier totals; not unique travelers, all airline passengers, "
                "airport congestion, flight locations, delays or real-time activity. Source periods are "
                "reported with a lag and may be revised. The published total, domestic and international "
                "series are retained independently; rounding may prevent exact reconciliation."
            ),
        },
        "period": {"start": EXPECTED_MONTHS[0], "end": EXPECTED_MONTHS[-1], "months": len(EXPECTED_MONTHS)},
        "rows": rows,
    }


def write_snapshot(path: Path, value: dict[str, object]) -> None:
    content = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    temp = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=path.parent, delete=False
        ) as stream:
            temp = Path(stream.name)
            stream.write(content)
            stream.flush()
        os.replace(temp, path)
    finally:
        if temp:
            temp.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT, help="Write a validated snapshot here")
    args = parser.parse_args()
    try:
        value = snapshot()
        write_snapshot(args.output, value)
    except (OSError, URLError, SourceError) as exc:
        print(f"BTS refresh failed: {exc}", file=sys.stderr)
        return 2
    print(f"Validated BTS catalog + data HTTP 200; saved {len(EXPECTED_MONTHS)} months to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
