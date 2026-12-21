from datetime import datetime, timezone
from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient

from icerx_data.api.app import create_app
from icerx_data.providers.ourairports import Repository, snapshot_from
from icerx_data.snapshots.archive import EditionArchive

_CSV = b"""ident,type,iso_country,scheduled_service,iata_code
a,large_airport,CA,yes,AAA
b,medium_airport,AU,no,BBB
"""


class Editions:
    def __init__(self):
        self.number = 0

    def fetch(self):
        self.number += 1
        data = _CSV if self.number == 1 else _CSV + f"new{self.number},small_airport,CA,no,\n".encode()
        edition = snapshot_from(data)
        edition.provenance.acquired_at = datetime(2026, 1, self.number, tzinfo=timezone.utc)
        return edition


def app_with_archive(tmp_path: Path, retention=30):
    archive = EditionArchive(tmp_path / "archive.sqlite3", keep=retention)
    repository = Repository(Editions(), tmp_path / "last.json", archive=archive)
    return create_app(repository), repository


def test_taxonomy_cited_graph_and_openapi(tmp_path):
    app, _repo = app_with_archive(tmp_path)
    with TestClient(app) as client:
        response = client.get("/v1/value-chain")
        assert response.status_code == 200
        result = response.json()
        assert len(result["nodes"]) == 7
        ids = {n["id"] for n in result["nodes"]}
        authorities = {s["id"] for s in result["sources"]}
        assert len(ids) == 7 and "not observed" in result["notice"]
        for node in result["nodes"]:
            assert authorities.issuperset(node["source_ids"]) and node["metric_labels"]
        for edge in result["edges"]:
            assert edge["source"] in ids and edge["target"] in ids and "weight" not in edge
        schema = client.get("/openapi.json").json()
        assert "EditionComparison" in schema["components"]["schemas"]
        assert "ValueChain" in schema["components"]["schemas"]


def test_editions_publish_verified_diff_only_after_local_archive_exists(tmp_path):
    app, repo = app_with_archive(tmp_path)
    with TestClient(app) as client:
        assert client.get("/v1/snapshots").json() == {"enabled": True, "limit": 15, "editions": []}
        assert client.get("/v1/countries?country=CA").status_code == 200
        first, _ = repo.get(offline=True)
        assert first.audit.included == 2
        second, mode = repo.get(refresh=True)
        assert mode == "live" and second.audit.included == 3

        current, previous = client.get("/v1/snapshots").json()["editions"]
        assert current["source_url"].startswith("https://") and previous["countries"] == 2
        before, after = previous["snapshot_id"], current["snapshot_id"]
        assert before != after
        detail = client.get(f"/v1/snapshots/{after}?country=CA&country=JP").json()
        assert detail["missing_countries"] == ["JP"]
        assert detail["countries"][0]["listed_sites"] == 2 and detail["audit"]["included"] == 3

        diff = client.get("/v1/snapshots/diff", params=[
            ("before", before), ("after", after), ("country", "CA"), ("country", "JP")
        ])
        assert diff.status_code == 200
        observed, absent = diff.json()["changes"]
        assert observed["listed_delta"] == 1 and observed["scheduled_flag_delta"] == 0
        assert absent["status"] == "missing_both" and absent["listed_delta"] is None
        assert client.get("/v1/snapshots/diff", params={"before": after, "after": before}).status_code == 422
        assert client.get("/v1/snapshots/not-an-id").status_code == 422
        assert client.get("/v1/snapshots/oa-" + "0" * 64).status_code == 404

        with sqlite3.connect(repo.archive.path) as db:
            db.execute("UPDATE editions_v1 SET payload = X'7b7d' WHERE snapshot_id = ?", (after,))
        assert client.get(f"/v1/snapshots/{after}").status_code == 503


def test_retention_dedup_and_disabled_mode(tmp_path):
    app, repo = app_with_archive(tmp_path, retention=1)
    first, _ = repo.get()
    repo.archive.record_live(first)
    assert len(repo.archive.list(15)) == 1
    second, _ = repo.get(refresh=True)
    kept, = repo.archive.list(15)
    assert kept.sha256 == second.provenance.sha256 and kept.sha256 != first.provenance.sha256
    disabled = create_app(Repository(Editions(), tmp_path / "none.json"))
    with TestClient(disabled) as client:
        assert client.get("/v1/snapshots").json()["enabled"] is False
        assert client.get("/v1/snapshots/oa-" + "0" * 64).status_code == 404


def test_passenger_series_keeps_historical_measure_and_cache_separate(tmp_path):
    import json

    from icerx_data.providers.world_bank import WBPassengerProvider

    queries = []

    def get_wdi(url):
        queries.append(url)
        row = {"country": {"id": "CA", "value": "Canada"}, "indicator": {"id": "IS.AIR.PSGR"}}
        return json.dumps([{"pages": 1, "lastupdated": "2026-12-16"}, [
            {**row, "date": "2024", "value": None},
            {**row, "date": "2023", "value": 88_618_000},
        ]]).encode()

    store = Repository(Editions(), tmp_path / "cache.json")
    provider = WBPassengerProvider(get_wdi)
    with TestClient(create_app(store, provider)) as client:
        url = "/v1/annual/passengers?country=CA&start_year=2022&end_year=2024"
        response = client.get(url)
        assert response.status_code == 200
        result = response.json()
        assert "not airport throughput" in result["methodology"]
        assert [r["passengers"] for r in result["series"]] == [None, 88_618_000, None]
        assert client.get(url).json() == result
        assert len(queries) == 1 and "country/CA/" in queries[0]
        assert "date=2022:2024" in queries[0]
        assert client.get("/v1/annual/passengers?country=CA&start_year=1960&end_year=2024").status_code == 422
        assert client.get("/v1/annual/passengers?country=INVALID").status_code == 422
        assert not store.cache.exists()


def test_passenger_series_rejects_untrusted_provider_payload(tmp_path):
    from icerx_data.providers.world_bank import WBPassengerProvider

    store = Repository(Editions(), tmp_path / "cache.json")
    with TestClient(create_app(store, WBPassengerProvider(lambda _url: b"[{}]"))) as client:
        response = client.get("/v1/annual/passengers?country=CA")
        assert response.status_code == 503 and response.headers["retry-after"] == "300"
