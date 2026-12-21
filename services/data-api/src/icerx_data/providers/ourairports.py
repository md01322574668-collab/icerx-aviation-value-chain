"""Source adapters with bounded input and an atomic last-good cache."""
import hashlib
import logging
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Lock
from typing import Protocol
from urllib.request import Request, urlopen

from icerx_data.domain.coverage import LIMIT, Provenance, Snapshot, parse

from icerx_data.snapshots.archive import ArchiveUnavailable, EditionArchive

logger = logging.getLogger(__name__)

URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
CACHE_LIMIT = 1024 * 1024


class SourceFailure(RuntimeError):
    """No usable source or permitted cache was available."""


def now():
    return datetime.now(timezone.utc)


class Source(Protocol):
    def fetch(self) -> Snapshot: ...


def snapshot_from(data: bytes, *, url: str = URL, modified=None, etag=None) -> Snapshot:
    countries, audit = parse(data)
    return Snapshot(provenance=Provenance(url=url, acquired_at=now(),
                    last_modified=modified, etag=etag, sha256=hashlib.sha256(data).hexdigest(),
                    bytes=len(data)), countries=countries, audit=audit)


class OurAirports:
    def fetch(self) -> Snapshot:
        request = Request(URL, headers={"User-Agent": "icerx-aviation-coverage/1.0"})
        with urlopen(request, timeout=20) as response:
            data = response.read(LIMIT + 1)
            return snapshot_from(data, url=response.url, modified=response.headers.get("Last-Modified"),
                                 etag=response.headers.get("ETag"))


def from_file(path: Path) -> Snapshot:
    with path.open("rb") as handle:
        data = handle.read(LIMIT + 1)
    # Never expose operator-local filenames or claim source authenticity.
    return snapshot_from(data, url="local OurAirports-format CSV (not authenticated)")


class Repository:
    def __init__(self, source: Source, cache: Path, ttl: timedelta = timedelta(hours=6),
                 max_stale: timedelta = timedelta(days=7), archive: EditionArchive | None = None):
        if not timedelta(0) <= ttl <= max_stale:
            raise ValueError("Cache policy requires 0 <= TTL <= max stale")
        self.source, self.cache, self.ttl, self.max_stale = source, cache, ttl, max_stale
        self._lock = Lock()
        self.archive = archive

    def _read(self):
        try:
            with self.cache.open("rb") as handle:
                data = handle.read(CACHE_LIMIT + 1)
            if len(data) <= CACHE_LIMIT:
                payload = Snapshot.model_validate_json(data)
                if payload.provenance.acquired_at.tzinfo is not None:
                    return payload
        except (OSError, ValueError):
            pass
        return None

    def _write(self, snapshot: Snapshot):
        parent = self.cache.parent
        parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".airports-", dir=parent)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(snapshot.model_dump_json().encode())
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, self.cache)
        finally:
            Path(tmp).unlink(missing_ok=True)

    def get(self, *, offline=False, refresh=False):
        with self._lock:
            cached = self._read()
            age = now() - cached.provenance.acquired_at if cached else None
            if offline:
                if cached:
                    return cached, "offline_cache"
                raise SourceFailure("Offline mode requires an existing validated cache")
            if age is not None and timedelta(0) <= age <= self.ttl and not refresh:
                return cached, "cache"
            try:
                snap = self.source.fetch()
            except (OSError, ValueError, TimeoutError) as exc:
                if age is not None and timedelta(0) <= age <= self.max_stale:
                    return cached, "stale_cache"
                raise SourceFailure("OurAirports unavailable and no permitted fallback") from exc
            try:
                self._write(snap)
            except OSError:
                pass  # A valid live response remains usable on read-only deployments.
            if self.archive is not None:
                try:
                    self.archive.record_live(snap)
                except ArchiveUnavailable:
                    logger.warning("Could not archive live OurAirports edition")
            return snap, "live"


def default_repository():
    root = Path(os.environ.get("XDG_CACHE_HOME", str(Path.home() / ".cache")))
    cache = Path(os.environ.get("ICERX_AVIATION_CACHE", str(root / "icerx-aviation" / "airports-v1.json")))
    archive_path = os.environ.get("ICERX_AVIATION_ARCHIVE")
    archive = EditionArchive(Path(archive_path)) if archive_path else None
    if archive is not None and archive.path.resolve() == cache.resolve():
        raise ValueError("Archive and live cache must be separate files")
    return Repository(OurAirports(), cache, archive=archive)
