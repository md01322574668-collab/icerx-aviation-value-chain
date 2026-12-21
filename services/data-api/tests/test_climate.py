from datetime import datetime, timedelta, timezone
import hashlib
import json

from fastapi.testclient import TestClient
import pytest

from icerx_data.api.app import create_app
from icerx_data.providers.noaa_climate import (
    ClimateQuery,
    ClimateUnavailable,
    NOAAClimateProvider,
    SOURCE_URL,
)


def _edition():
    return {
        "description": {"title": "Contiguous U.S. Average Temperature", "units": "Degrees Fahrenheit"},
        "data": {f"{y}{m:02d}": {"value": m + 40}
                 for y in range(1991, 2025) for m in range(1, 13)},
    }


def _bytes():
    return json.dumps(_edition()).encode()


class FixtureUpstream:
    def __init__(self):
        self.now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.error = False
        self.calls = 0

    def clock(self):
        return self.now

    def fetch(self):
        self.calls += 1
        if self.error:
            raise TimeoutError("upstream test failure")
        return _bytes()


def test_live_contract_and_cached_edition_are_consistent():
    upstream = FixtureUpstream()
    service = NOAAClimateProvider(upstream.fetch, upstream.clock)
    selection = ClimateQuery(start_year=2024, end_year=2024)
    report = service.get(selection)
    assert report.mode == "live" and report.region == "contiguous_us"
    assert report.unit == "°F" and report.source_url == SOURCE_URL
    assert report.coverage_start_year == 1991 and report.coverage_end_year == 2024
    assert len(report.series) == 12
    assert (report.series[0].month, report.series[-1].month) == ("2024-01", "2024-12")
    assert report.sha256 == hashlib.sha256(_bytes()).hexdigest()
    assert report.acquired_at == upstream.now
    assert service.get(selection).mode == "cache" and upstream.calls == 1


def test_stale_is_bounded_and_labeled_never_synthetic():
    upstream = FixtureUpstream()
    service = NOAAClimateProvider(upstream.fetch, upstream.clock)
    previous = service.get(ClimateQuery())
    upstream.now += timedelta(days=2)
    upstream.error = True
    report = service.get(ClimateQuery())
    assert report.mode == "stale_cache" and report.sha256 == previous.sha256
    assert report.acquired_at == previous.acquired_at and report.series == previous.series
    assert service.get(ClimateQuery()).mode == "stale_cache" and upstream.calls == 2
    upstream.now += timedelta(days=6)
    with pytest.raises(ClimateUnavailable):
        service.get(ClimateQuery())


@pytest.mark.parametrize("change", [
    lambda x: x["data"].pop("202401"),
    lambda x: x["description"].update(units="Degrees Celsius"),
    lambda x: x["description"].update(title="Local site temperature"),
    lambda x: x["data"]["202401"].update(value="40"),
    lambda x: x["data"]["202401"].update(value=True),
])
def test_bad_source_not_accepted(change):
    doc = _edition()
    change(doc)
    service = NOAAClimateProvider(lambda: json.dumps(doc).encode())
    with pytest.raises(ClimateUnavailable):
        service.get(ClimateQuery())


def test_http_contract_scope_and_unavailability():
    upstream = FixtureUpstream()
    service = NOAAClimateProvider(upstream.fetch, upstream.clock)
    with TestClient(create_app(climate=service)) as client:
        response = client.get("/v1/climate/monthly?start_year=2020&end_year=2024")
        assert response.status_code == 200
        report = response.json()
        assert len(report["series"]) == 60 and report["series"][0]["month"] == "2020-01"
        assert "operational risk" in report["notice"]
        for query in [
            "region=airport", "indicator=wind", "start_year=1990", "end_year=2025",
            "start_year=2000&end_year=2020", "start_year=2024&end_year=2020",
            "icao=AAA", "start_year=2020&start_year=2021", "latitude=1",
        ]:
            assert client.get("/v1/climate/monthly?" + query).status_code == 422
        capabilities = {row["id"]: row for row in client.get("/v1/providers").json()["providers"]}
        assert capabilities["noaa_historical_climate"]["endpoint"] == "/v1/climate/monthly"
        assert capabilities["weather"]["state"] == "unsupported"
        assert capabilities["weather"]["endpoint"] is None
        assert not any("/weather" in path for path in client.get("/openapi.json").json()["paths"])
        assert upstream.calls == 1

    upstream.error = True
    with TestClient(create_app(climate=NOAAClimateProvider(upstream.fetch, upstream.clock))) as client:
        response = client.get("/v1/climate/monthly")
        assert response.status_code == 503 and response.headers["retry-after"] == "300"
        assert "series" not in response.json()
