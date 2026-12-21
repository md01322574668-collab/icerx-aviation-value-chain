"""Explicitly enabled archival store for bounded country-aggregate editions."""
from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import hashlib
import math
from pathlib import Path
import re
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from icerx_data.domain.coverage import TYPES, Audit, CountryCoverage, Snapshot

_ID = re.compile(r"oa-[a-f0-9]{64}")
_TRUSTED = {
    "https://davidmegginson.github.io/ourairports-data/airports.csv",
    "https://ourairports.com/data/airports.csv",
}
_MAX_PAYLOAD = 1024 * 1024
_RETENTION = 30


class ArchiveUnavailable(RuntimeError):
    """Archive cannot be opened or an edition cannot be verified."""


class Edition(BaseModel):
    snapshot_id: str = Field(pattern=r"^oa-[a-f0-9]{64}$")
    source_url: str
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    acquired_at: datetime
    last_modified: str | None = None
    countries: int = Field(ge=1, le=676)


class EditionIndex(BaseModel):
    enabled: bool
    limit: int
    editions: list[Edition]


class EditionDetail(BaseModel):
    edition: Edition
    audit: Audit
    missing_countries: list[str]
    countries: list[CountryCoverage]


class CountryChange(BaseModel):
    country: str
    status: Literal["comparable", "missing_before", "missing_after", "missing_both"]
    listed_delta: int | None
    scheduled_flag_delta: int | None
    iata_coded_delta: int | None
    scheduled_share_delta_pp: float | None


CoverageMetric = Literal["listed_sites", "scheduled_sites", "iata_coded_sites", "scheduled_share_pct"]


class MetricChange(BaseModel):
    key: str
    country: str
    metric: CoverageMetric
    unit: Literal["count", "percentage_points"]
    before: float | None
    after: float | None
    delta: float | None
    delta_pct: float | None
    direction: Literal["up", "down", "unchanged", "unavailable"]
    relative_status: Literal["available", "zero_baseline", "missing"]


class LargestMover(BaseModel):
    key: str
    delta_pct: float


class DiffSummary(BaseModel):
    compared_countries: int
    changed_metrics: int
    largest_mover: LargestMover | None


class EditionComparison(BaseModel):
    before: Edition
    after: Edition
    changes: list[CountryChange]
    domain: Literal["coverage"] = "coverage"
    summary: DiffSummary
    diffs: list[MetricChange]
    notice: str = ("Changes describe differently dated captured inventory editions, not real airport openings, "
                   "closures, traffic, or acting on flight conditions. Relative change is null for zero or "
                   "missing reference values; share differences use percentage points.")


class EditionArchive:
    """SQLite retention is an edition cap, additionally limited to 64 MiB of main pages."""

    def __init__(self, path: Path, keep: int = _RETENTION):
        if not 1 <= keep <= _RETENTION:
            raise ValueError("Archive retention must be between 1 and 30")
        self.path, self.keep = path, keep

    def _connect(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, timeout=5)
        try:
            page_size = connection.execute("PRAGMA page_size").fetchone()[0]
            connection.execute(f"PRAGMA max_page_count={64 * 1024 * 1024 // page_size}")
            connection.execute("""
                CREATE TABLE IF NOT EXISTS editions_v1(
                    snapshot_id TEXT PRIMARY KEY,
                    acquired_at TEXT NOT NULL,
                    source_url TEXT NOT NULL,
                    source_sha256 TEXT NOT NULL,
                    last_modified TEXT,
                    countries INTEGER NOT NULL,
                    payload_sha256 TEXT NOT NULL,
                    payload BLOB NOT NULL
                )
            """)
            return connection
        except sqlite3.Error:
            connection.close()
            raise

    @staticmethod
    def _edition(snapshot: Snapshot) -> Edition:
        p = snapshot.provenance
        return Edition(snapshot_id="oa-" + p.sha256, source_url=p.url, sha256=p.sha256,
                       acquired_at=p.acquired_at, last_modified=p.last_modified,
                       countries=len(snapshot.countries))

    @staticmethod
    def _check_aggregate(snapshot: Snapshot) -> None:
        codes = set()
        included = 0
        for row in snapshot.countries:
            if (not re.fullmatch(r"[A-Z]{2}", row.country) or row.country in codes
                    or row.listed_sites <= 0
                    or min(row.scheduled_sites, row.scheduled_status_missing,
                           row.iata_coded_sites, row.invalid_iata_codes) < 0
                    or row.scheduled_sites + row.scheduled_status_missing > row.listed_sites
                    or row.iata_coded_sites + row.invalid_iata_codes > row.listed_sites
                    or not set(row.by_type).issubset(TYPES)
                    or any(count <= 0 for count in row.by_type.values())
                    or sum(row.by_type.values()) != row.listed_sites
                    or not math.isfinite(row.scheduled_share_pct)
                    or abs(row.scheduled_share_pct - 100 * row.scheduled_sites / row.listed_sites) > 0.0051):
                raise ArchiveUnavailable("Stored national aggregates are inconsistent")
            codes.add(row.country)
            included += row.listed_sites
        audit = snapshot.audit.model_dump()
        total = audit.pop("total_rows")
        if (sum(audit.values()) != total or audit["included"] != included
                or any(value < 0 for value in audit.values())):
            raise ArchiveUnavailable("Stored audit counters are inconsistent")

    def _reader(self):
        # Read paths must not initialize or modify an archive. In particular,
        # a new configuration with no captures yields an empty list without writes.
        if not self.path.exists():
            return None
        return sqlite3.connect(self.path.absolute().as_uri() + "?mode=ro", uri=True, timeout=5)

    def _verified(self, db, identifier):
        row = db.execute("""
            SELECT source_url, source_sha256, acquired_at, last_modified, countries,
                   payload_sha256, payload
            FROM editions_v1 WHERE snapshot_id = ? AND length(payload) <= ?
        """, (identifier, _MAX_PAYLOAD)).fetchone()
        if row is None:
            if db.execute("SELECT 1 FROM editions_v1 WHERE snapshot_id = ?", (identifier,)).fetchone():
                raise ArchiveUnavailable("Stored edition exceeds the payload limit")
            return None
        url, source_hash, fetched, modified, count, payload_hash, payload = row
        if not isinstance(payload, bytes) or hashlib.sha256(payload).hexdigest() != payload_hash:
            raise ArchiveUnavailable("Stored edition checksum mismatch")
        snapshot = Snapshot.model_validate_json(payload)
        edition = self._edition(snapshot)
        if (edition.snapshot_id != identifier or edition.source_url not in _TRUSTED
                or edition.acquired_at.utcoffset() is None
                or (edition.source_url, edition.sha256,
                    edition.acquired_at.astimezone(timezone.utc).isoformat(),
                    edition.last_modified, edition.countries) !=
                (url, source_hash, fetched, modified, count)):
            raise ArchiveUnavailable("Stored edition provenance mismatch")
        self._check_aggregate(snapshot)
        return edition, snapshot

    def record_live(self, snapshot: Snapshot) -> None:
        """Persist successful live ingest only; the caller never passes stale or offline data."""
        meta = self._edition(snapshot)
        if meta.source_url not in _TRUSTED or meta.acquired_at.utcoffset() is None:
            raise ArchiveUnavailable("Edition is not from an approved source")
        self._check_aggregate(snapshot)
        payload = snapshot.model_dump_json().encode()
        if len(payload) > _MAX_PAYLOAD:
            raise ArchiveUnavailable("Edition payload exceeds archive limit")
        try:
            with closing(self._connect()) as db, db:
                db.execute("BEGIN IMMEDIATE")
                db.execute("""
                    INSERT OR IGNORE INTO editions_v1 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, (meta.snapshot_id, meta.acquired_at.astimezone(timezone.utc).isoformat(),
                      meta.source_url, meta.sha256, meta.last_modified, meta.countries,
                      hashlib.sha256(payload).hexdigest(), payload))
                db.execute("""
                    DELETE FROM editions_v1 WHERE snapshot_id IN (
                      SELECT snapshot_id FROM editions_v1
                      ORDER BY acquired_at DESC, snapshot_id DESC LIMIT -1 OFFSET ?
                    )
                """, (self.keep,))
        except (sqlite3.Error, OSError):
            raise ArchiveUnavailable("Archive write unavailable") from None

    def list(self, limit: int) -> list[Edition]:
        if type(limit) is not int or not 1 <= limit <= _RETENTION:
            raise ValueError("Archive index limit must be 1–30")
        try:
            reader = self._reader()
            if reader is None:
                return []
            with closing(reader) as db, db:
                db.execute("BEGIN")
                rows = db.execute("""
                    SELECT snapshot_id FROM editions_v1
                    ORDER BY acquired_at DESC, snapshot_id DESC LIMIT ?
                """, (limit,)).fetchall()
                verified = []
                for (identifier,) in rows:
                    result = self._verified(db, identifier)
                    if result is None:
                        raise ArchiveUnavailable("Indexed edition is unavailable")
                    verified.append(result[0])
                return verified
        except (sqlite3.Error, OSError, ValueError, TypeError):
            raise ArchiveUnavailable("Archive index unavailable") from None

    def get_many(self, *ids: str) -> list[tuple[Edition, Snapshot] | None]:
        """Read and verify one or two exact editions in one read-only transaction."""
        if not ids or len(ids) > 2 or any(not _ID.fullmatch(i) for i in ids):
            raise ValueError("Expected one or two valid edition identifiers")
        try:
            reader = self._reader()
            if reader is None:
                return [None] * len(ids)
            with closing(reader) as db, db:
                db.execute("BEGIN")
                return [self._verified(db, i) for i in ids]
        except (sqlite3.Error, OSError, ValueError, TypeError):
            raise ArchiveUnavailable("Archive read unavailable") from None
