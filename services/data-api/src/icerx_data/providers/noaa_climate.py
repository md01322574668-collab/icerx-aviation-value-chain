"""NOAA/NCEI historical climate context; no operational or site-level weather."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
from threading import Lock
from typing import Literal
from urllib.request import HTTPRedirectHandler, Request, build_opener

from pydantic import BaseModel, ConfigDict, Field, model_validator

SOURCE_URL = ("https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/"
              "national/time-series/110/tavg/1/0/1991-2024.json")
DEMO_SOURCE_URL = SOURCE_URL.replace("1991-2024.json", "2020-2024.json")
METHODOLOGY_URL = (
    "https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc%3AC00005"
)
START_YEAR = 1991
END_YEAR = 2024
MAX_BYTES = 64 * 1024
MAX_WINDOW_YEARS = 10
NOTICE = ("National monthly area-average temperature across the contiguous United States, "
          "excluding Alaska and Hawaii. Historical context only; these values do not represent "
          "airport conditions, forecasts, disruption, or operational risk.")



class ClimateUnavailable(RuntimeError):
    """No valid source representation is available within the cache policy."""


class ClimateQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    region: Literal["contiguous_us"] = "contiguous_us"
    indicator: Literal["mean_temperature"] = "mean_temperature"
    start_year: int = Field(default=2020, ge=START_YEAR, le=END_YEAR)
    end_year: int = Field(default=2024, ge=START_YEAR, le=END_YEAR)

    @model_validator(mode="after")
    def ordered_window(self):
        if not 1 <= self.end_year - self.start_year + 1 <= MAX_WINDOW_YEARS:
            raise ValueError("Select an ascending historical window of up to 10 years.")
        return self


class ClimatePoint(BaseModel):
    model_config = ConfigDict(frozen=True)
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    value: float


class ClimateSeries(BaseModel):
    region: Literal["contiguous_us"] = "contiguous_us"
    indicator: Literal["mean_temperature"] = "mean_temperature"
    unit: Literal["°F"] = "°F"
    source_url: str = SOURCE_URL
    methodology_url: str = METHODOLOGY_URL
    acquired_at: datetime
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    mode: Literal["live", "cache", "stale_cache"]
    coverage_start_year: Literal[1991] = START_YEAR
    coverage_end_year: Literal[2024] = END_YEAR
    start_year: int
    end_year: int
    series: list[ClimatePoint] = Field(min_length=12, max_length=120)
    notice: str = NOTICE


class _RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _read_source(url: str = SOURCE_URL) -> bytes:
    if url not in {SOURCE_URL, DEMO_SOURCE_URL}:
        raise ClimateUnavailable("Unexpected NOAA source URL.")
    request = Request(url, headers={"User-Agent": "icerx-aviation-historical-climate/1.0",
                                          "Accept": "application/json"})
    with build_opener(_RejectRedirect()).open(request, timeout=8) as response:
        if response.geturl() != url or response.headers.get_content_type() != "application/json":
            raise ClimateUnavailable("Unexpected NOAA edition response.")
        return response.read(MAX_BYTES + 1)


def _unique_pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ClimateUnavailable("NOAA response contains duplicate keys.")
        result[key] = value
    return result


def _parse(raw: bytes, start_year: int = START_YEAR) -> tuple[ClimatePoint, ...]:
    if not raw or len(raw) > MAX_BYTES:
        raise ClimateUnavailable("NOAA response was empty or oversized.")
    doc = json.loads(raw, object_pairs_hook=_unique_pairs)
    desc = doc["description"]
    if (desc["title"] != "Contiguous U.S. Average Temperature"
            or desc["units"] != "Degrees Fahrenheit"):
        raise ClimateUnavailable("NOAA region, measure, or units changed.")
    rows = doc["data"]
    if not isinstance(rows, dict) or rows.keys() != {
        f"{year}{month:02d}" for year in range(start_year, END_YEAR + 1) for month in range(1, 13)
    }:
        raise ClimateUnavailable("NOAA edition does not cover every expected historical month.")
    ordered = []
    for month, row in sorted(rows.items()):
        value = row["value"]
        if type(value) not in {float, int} or not math.isfinite(value) or not -100 <= value <= 150:
            raise ClimateUnavailable("NOAA returned an invalid temperature.")
        ordered.append(ClimatePoint(month=f"{month[:4]}-{month[4:]}", value=value))
    return tuple(ordered)


class NOAAClimateProvider:
    """One bounded, source-specific last-good edition; no cross-provider or synthetic fallback."""

    def __init__(self, fetch=None, clock=None):
        self._fetch = fetch or _read_source
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._lock = Lock()
        self._edition = None
        self._failed_at = None

    def get(self, selection: ClimateQuery) -> ClimateSeries:
        with self._lock:
            now = self._clock()
            edition = self._edition
            age = now - edition[0] if edition is not None else None
            if age is not None and timedelta(0) <= age <= timedelta(hours=24):
                mode = "cache"
            else:
                mode = None
                if self._failed_at is None or now - self._failed_at >= timedelta(minutes=5):
                    try:
                        payload = self._fetch()
                        parsed = _parse(payload)
                        edition = (self._clock(), hashlib.sha256(payload).hexdigest(), parsed)
                        self._edition = edition
                        self._failed_at = None
                        mode = "live"
                    except (OSError, ClimateUnavailable, ValueError, KeyError, TypeError, OverflowError):
                        self._failed_at = self._clock()
                if mode is None:
                    if edition is None or not timedelta(0) <= self._clock() - edition[0] <= timedelta(days=7):
                        raise ClimateUnavailable("NOAA historical climate context unavailable.")
                    mode = "stale_cache"

            acquired, fingerprint, points = edition
            first, last = f"{selection.start_year}-01", f"{selection.end_year}-12"
            return ClimateSeries(
                acquired_at=acquired, sha256=fingerprint, mode=mode,
                start_year=selection.start_year, end_year=selection.end_year,
                series=[p for p in points if first <= p.month <= last],
            )
