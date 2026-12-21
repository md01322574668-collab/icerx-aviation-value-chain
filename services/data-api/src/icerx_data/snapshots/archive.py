"""Explicitly enabled archival store for bounded country-aggregate editions."""
from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import re
import sqlite3
from typing import Literal

from pydantic import BaseModel, Field

from icerx_data.domain.coverage import Audit, CountryCoverage, Snapshot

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
    snapshot_id: str
    source_url: str
    sha256: str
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


class EditionComparison(BaseModel):
    before: Edition
    after: Edition
    changes: list[CountryChange]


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

    def record_live(self, snapshot: Snapshot) -> None:
        """Persist successful live ingest only; the caller never passes stale or offline data."""
        meta = self._edition(snapshot)
        if meta.source_url not in _TRUSTED or meta.acquired_at.utcoffset() is None:
            raise ArchiveUnavailable("Edition is not from an approved source")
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
        try:
            with closing(self._connect()) as db:
                rows = db.execute("""
                    SELECT snapshot_id, source_url, source_sha256, acquired_at, last_modified, countries
                    FROM editions_v1 ORDER BY acquired_at DESC, snapshot_id DESC LIMIT ?
                """, (limit,)).fetchall()
            return [
                Edition(snapshot_id=i, source_url=u, sha256=h, acquired_at=t, last_modified=m, countries=n)
                for i, u, h, t, m, n in rows
            ]
        except (sqlite3.Error, OSError, ValueError):
            raise ArchiveUnavailable("Archive index unavailable") from None

    def get_many(self, *ids: str) -> list[tuple[Edition, Snapshot] | None]:
        """Read a pair in one consistent transaction; verify checksums and stored provenance."""
        if not ids or len(ids) > 2 or any(not _ID.fullmatch(i) for i in ids):
            raise ValueError("Expected one or two valid edition identifiers")
        output = []
        try:
            with closing(self._connect()) as db, db:
                db.execute("BEGIN")
                for i in ids:
                    row = db.execute("""
                        SELECT source_url, source_sha256, acquired_at, last_modified, countries,
                            payload_sha256, payload
                        FROM editions_v1 WHERE snapshot_id = ? AND length(payload) <= ?
                    """, (i, _MAX_PAYLOAD)).fetchone()
                    if row is None:
                        if db.execute("SELECT 1 FROM editions_v1 WHERE snapshot_id = ?", (i,)).fetchone():
                            raise ArchiveUnavailable("Stored edition exceeds the payload limit")
                        output.append(None)
                        continue
                    url, source_hash, fetched, modified, count, payload_hash, payload = row
                    if hashlib.sha256(payload).hexdigest() != payload_hash:
                        raise ArchiveUnavailable("Stored edition checksum mismatch")
                    snapshot = Snapshot.model_validate_json(payload)
                    edition = self._edition(snapshot)
                    if (edition.snapshot_id != i or edition.source_url not in _TRUSTED
                            or (edition.source_url, edition.sha256,
                                edition.acquired_at.astimezone(timezone.utc).isoformat(),
                                edition.last_modified, edition.countries) !=
                            (url, source_hash, fetched, modified, count)):
                        raise ArchiveUnavailable("Stored edition provenance mismatch")
                    output.append((edition, snapshot))
            return output
        except (sqlite3.Error, OSError, ValueError, TypeError):
            raise ArchiveUnavailable("Archive read unavailable") from None
