"""Bounded inquiry into the public, historical WDI passenger-carriage series."""
from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
import json
import math
from threading import Lock
from typing import Literal
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from pydantic import BaseModel, Field

from icerx_data.domain.coverage import normalize_country

INDICATOR = "IS.AIR.PSGR"
SOURCE = "https://data.worldbank.org/indicator/" + INDICATOR
API = "https://api.worldbank.org/v2/country"
MIN_YEAR = 1960
MAX_SPAN = 20
MAX_BYTES = 128 * 1024
CACHE_ENTRIES = 32
CAVEAT = ("Annual passengers carried by airlines registered in the reporting economy (domestic and international); "
          "not airport throughput, passenger nationality, individual flights, or a facility-level count. "
          "Null is unavailable, not zero. WDI values can be revised.")


class HistoricalSourceError(RuntimeError):
    """The provider did not supply a validated annual series."""


class PassengerPoint(BaseModel):
    country: str
    year: int
    passengers: int | None = Field(ge=0)


class PassengerHistory(BaseModel):
    indicator: Literal["IS.AIR.PSGR"] = INDICATOR
    source_url: Literal["https://data.worldbank.org/indicator/IS.AIR.PSGR"] = SOURCE
    methodology: str = CAVEAT
    reporting_economy: str
    country: str
    acquired_at: datetime
    source_last_updated: date | None = None
    series: list[PassengerPoint]


def _download(url: str) -> bytes:
    request = Request(url, headers={"User-Agent": "icerx-aviation-research/1.1",
                                     "Accept": "application/json"})
    with urlopen(request, timeout=10) as response:
        if not response.url.startswith(API + "/"):
            raise HistoricalSourceError("Unexpected World Bank response origin.")
        return response.read(MAX_BYTES + 1)


class WBPassengerProvider:
    def __init__(self, fetch=None):
        self._fetch = fetch or _download
        self._cache = OrderedDict()
        self._lock = Lock()

    def get(self, country: str, start_year: int, end_year: int) -> PassengerHistory:
        country = normalize_country(country)
        now = datetime.now(timezone.utc)
        if (not MIN_YEAR <= start_year <= end_year <= now.year
                or end_year - start_year >= MAX_SPAN):
            raise ValueError("Select an ascending range of up to 20 years from 1960 to the current year.")
        key = (country, start_year, end_year)
        with self._lock:
            entry = self._cache.get(key)
            if entry is not None and now - entry.acquired_at <= timedelta(hours=6):
                self._cache.move_to_end(key)
                return entry
        query = urlencode({"date": f"{start_year}:{end_year}", "format": "json",
                           "per_page": max(10, end_year - start_year + 1)}, safe=":")
        try:
            data = self._fetch(f"{API}/{country}/indicator/{INDICATOR}?{query}")
            if len(data) > MAX_BYTES:
                raise HistoricalSourceError("World Bank response exceeded the size limit.")
            meta, rows = json.loads(data)
            if int(meta["pages"]) != 1 or not rows or not isinstance(rows, list) or len(rows) > MAX_SPAN:
                raise HistoricalSourceError("World Bank did not return a complete annual series.")
            values = {}
            label = ""
            for row in rows:
                row_year = int(row["date"])
                raw = row["value"]
                if (row["country"]["id"] != country or row["indicator"]["id"] != INDICATOR
                        or not start_year <= row_year <= end_year or row_year in values
                        or (raw is not None and (type(raw) not in {int, float} or
                            not math.isfinite(raw) or int(raw) != raw or not 0 <= raw <= 10**12))):
                    raise HistoricalSourceError("Unexpected World Bank indicator or observation.")
                label = str(row["country"]["value"]).strip()[:120]
                values[row_year] = None if raw is None else int(raw)
            entry = PassengerHistory(
                reporting_economy=label, country=country, acquired_at=datetime.now(timezone.utc),
                source_last_updated=meta.get("lastupdated") or None,
                series=[PassengerPoint(country=country, year=y, passengers=values.get(y))
                        for y in range(start_year, end_year + 1)],
            )
        except (OSError, ValueError, TypeError, KeyError, OverflowError):
            raise HistoricalSourceError("Historical World Bank series is unavailable.") from None
        with self._lock:
            self._cache[key] = entry
            self._cache.move_to_end(key)
            while len(self._cache) > CACHE_ENTRIES:
                self._cache.popitem(last=False)
        return entry
